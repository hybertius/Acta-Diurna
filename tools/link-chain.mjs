#!/usr/bin/env node
// Offline tool for the shared chain link format (docs/link-chain.md).
// Signing commands use a private key file Sloth passes explicitly; verify commands use public keys only.
// Never runs gpg, never runs git, never reads or writes anything except the file paths given on argv.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GENESIS_PREV,
  signLink,
  verifyChain,
  verifyCodeTransfer,
  linkDigest,
  normalizePublicKey,
} from "../src/scripts/link-chain.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function b64ToBytes(b64) {
  const clean = b64.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
}
function bytesToB64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function toPem(derBytes, label) {
  const b64 = bytesToB64(derBytes).replace(/(.{64})/g, "$1\n");
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

function parseFlags(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      const key = args[i].slice(2);
      const val = args[i + 1] && !args[i + 1].startsWith("--") ? args[++i] : true;
      out[key] = val;
    } else out._.push(args[i]);
  }
  return out;
}

function need(flags, name) {
  if (!flags[name] || flags[name] === true) throw new Error(`missing --${name}`);
  return flags[name];
}

async function importPrivate(pem) {
  return crypto.subtle.importKey("pkcs8", b64ToBytes(pem), { name: "Ed25519" }, true, ["sign"]);
}
async function importPublic(pem) {
  return crypto.subtle.importKey("spki", b64ToBytes(normalizePublicKey(pem)), { name: "Ed25519" }, true, ["verify"]);
}
async function publicPairFromPrivate(privateKey) {
  const jwk = await crypto.subtle.exportKey("jwk", privateKey);
  const rawX = Uint8Array.from(atob(jwk.x.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const header = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];
  const spki = Uint8Array.from([...header, ...rawX]);
  const publicKey = await crypto.subtle.importKey("spki", spki, { name: "Ed25519" }, true, ["verify"]);
  return { privateKey, publicKey };
}

const flags = parseFlags(process.argv.slice(2));
const cmd = flags._[0];

try {
  if (cmd === "keygen") {
    const outDir = resolve(need(flags, "out"));
    const insideRepo = outDir === repoRoot || outDir.startsWith(repoRoot + "\\") || outDir.startsWith(repoRoot + "/");
    if (insideRepo) throw new Error("Refusing to write a private key inside the repository. Pick a folder outside any repo.");
    mkdirSync(outDir, { recursive: true });
    const kp = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
    const privDer = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
    const pubDer = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey));
    writeFileSync(join(outDir, "acta-link-private.pem"), toPem(privDer, "PRIVATE KEY"), { mode: 0o600 });
    writeFileSync(join(outDir, "acta-link-public.pem"), toPem(pubDer, "PUBLIC KEY"));
    console.log(`Wrote public key:  ${join(outDir, "acta-link-public.pem")}`);
    console.log(`Wrote private key: ${join(outDir, "acta-link-private.pem")} (keep private, outside repos)`);
  } else if (cmd === "sign") {
    const kind = need(flags, "kind");
    const inputPath = resolve(need(flags, "input"));
    const from = need(flags, "from");
    const ref = need(flags, "ref");
    const privateKey = await importPrivate(readFileSync(resolve(need(flags, "key")), "utf8"));
    let publicKey;
    if (flags.pubkey) publicKey = await importPublic(readFileSync(resolve(flags.pubkey), "utf8"));
    else publicKey = (await publicPairFromPrivate(privateKey)).publicKey;

    let prevSha256 = GENESIS_PREV;
    let chainArr = null;
    let chainPath = null;
    if (flags.chain) {
      chainPath = resolve(flags.chain);
      try { chainArr = JSON.parse(readFileSync(chainPath, "utf8")); } catch { chainArr = []; }
      if (!Array.isArray(chainArr)) throw new Error("--chain file must contain a JSON array");
      if (chainArr.length) prevSha256 = await linkDigest(chainArr[chainArr.length - 1]);
    } else if (flags.prev) {
      const prevLink = JSON.parse(readFileSync(resolve(flags.prev), "utf8"));
      prevSha256 = await linkDigest(prevLink);
    }

    const content = readFileSync(inputPath);
    const link = await signLink({ kind, content, from, ref, prevSha256 }, { privateKey, publicKey });
    const cleanLink = { ...link };
    delete cleanLink.linkDigest;
    if (chainArr) {
      chainArr.push(cleanLink);
      writeFileSync(chainPath, JSON.stringify(chainArr, null, 2) + "\n");
    }
    const outJson = JSON.stringify(cleanLink, null, 2) + "\n";
    if (flags.out) writeFileSync(resolve(flags.out), outJson);
    process.stdout.write(outJson);
  } else if (cmd === "verify") {
    const chainPath = resolve(need(flags, "chain"));
    const keysPath = resolve(need(flags, "keys"));
    const chain = JSON.parse(readFileSync(chainPath, "utf8"));
    const keys = JSON.parse(readFileSync(keysPath, "utf8"));
    const res = await verifyChain(chain, keys);
    if (!res.ok) {
      console.error(`Chain FAIL: ${res.why}`);
      process.exit(1);
    }
    chain.forEach((l, i) => console.log(`[ok] ${i}  ${l.kind}  ref=${l.ref}  from=${l.from}  signer=${res.signers[i]}`));
    console.log(`Chain OK: ${res.count} links, head ${res.head}`);
  } else if (cmd === "verify-patch") {
    const link = JSON.parse(readFileSync(resolve(need(flags, "link")), "utf8"));
    const patch = readFileSync(resolve(need(flags, "patch")));
    const keys = JSON.parse(readFileSync(resolve(need(flags, "keys")), "utf8"));
    let previousLink = null;
    if (flags.prev) previousLink = JSON.parse(readFileSync(resolve(flags.prev), "utf8"));
    const res = await verifyCodeTransfer({ link, patch, trustedPublicKeys: keys, previousLink });
    if (!res.ok) {
      console.error(`Patch link FAIL: ${res.why}`);
      process.exit(1);
    }
    console.log(`Patch link OK (signer ${res.signer}, digest ${res.digest})`);
  } else {
    console.log(`Usage:
  node tools/link-chain.mjs keygen --out <folder-outside-repos>
  node tools/link-chain.mjs sign --kind code-transfer|log-entry --input <file> --from <label> --ref <id> --key <private.pem> [--pubkey <public.pem>] [--chain <chain.json> | --prev <prev-link.json>] [--out <link.json>]
  node tools/link-chain.mjs verify --chain <chain.json> --keys <trusted-public-keys.json>
  node tools/link-chain.mjs verify-patch --link <link.json> --patch <file.patch> --keys <trusted-public-keys.json> [--prev <prev-link.json>]

trusted-public-keys.json holds public keys only, e.g. { "Sloth": "-----BEGIN PUBLIC KEY-----..." }`);
  }
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(2);
}
