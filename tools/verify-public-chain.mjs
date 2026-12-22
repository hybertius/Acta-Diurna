#!/usr/bin/env node
// Public-only verifier for published public logs — used in CI (no private keys in CI secrets) and offline
// by anyone holding a handed-over copy. Never decrypts, never loads private keys, never runs gpg or git.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { verifyPublicLogBundle } from "../src/scripts/public-log-format.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flagVal = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const hasFlag = (name) => args.includes(`--${name}`);
const release = hasFlag("release");
const dirArg = flagVal("dir") || repoRoot;
const bundleArg = flagVal("bundle");
const dataDir = existsSync(join(dirArg, "src", "public-logs.chain.json")) ? join(dirArg, "src") : dirArg;

function readJson(name) {
  return JSON.parse(readFileSync(join(dataDir, name), "utf8"));
}

try {
  const chain = readJson("public-logs.chain.json");
  const payloads = readJson("public-logs.payloads.json");
  const keys = readJson("public-chain-keys.json");

  const res = await verifyPublicLogBundle(chain, payloads, keys);
  if (!res.ok) {
    console.error(`Public log verification FAILED (${res.stage}): ${res.why}`);
    process.exit(1);
  }

  let config = {};
  let noticeHtml = "";
  try { config = readJson("public-logs-config.json"); } catch {}
  try { noticeHtml = readFileSync(join(dataDir, "public-logs-notice.html"), "utf8"); } catch {}

  const at = String.fromCharCode(64);
  const mailboxOk = typeof config.contactMailbox === "string" && config.contactMailbox.includes(at) && !/\s/.test(config.contactMailbox) && !/[<>]/.test(config.contactMailbox);
  const pgpKeyOk = typeof config.gpgPublicKeyPem === "string" && config.gpgPublicKeyPem.includes("BEGIN PGP PUBLIC KEY BLOCK");
  const keyIdOk = typeof config.gpgKeyId === "string" && config.gpgKeyId.trim().length >= 8;
  const versionOk = typeof config.noticeVersion === "string" && config.noticeVersion.trim() !== "" && !config.noticeVersion.startsWith("v0");
  const noticeOk = noticeHtml.length > 0 && !noticeHtml.includes("PLACEHOLDER-LEGAL-TEXT");

  if (release) {
    const missing = [];
    if (!mailboxOk) missing.push("contactMailbox (placeholder or missing)");
    if (!pgpKeyOk) missing.push("gpgPublicKeyPem (Sloth's GPG public key not set)");
    if (!keyIdOk) missing.push("gpgKeyId (GPG key ID/fingerprint not set)");
    if (!versionOk) missing.push("noticeVersion (still draft v0)");
    if (!noticeOk) missing.push("public-logs-notice.html (still contains PLACEHOLDER-LEGAL-TEXT)");
    if (missing.length) {
      console.error(`Release gate REFUSED to allow publishing with unfinished config:\n  - ${missing.join("\n  - ")}`);
      process.exit(1);
    }
  } else if (!mailboxOk || !pgpKeyOk || !noticeOk) {
    console.log("Note: non-release mode — config/notice placeholders present (release gate would block publishing).");
  }

  if (bundleArg) {
    const out = resolve(bundleArg);
    mkdirSync(join(out, "scripts"), { recursive: true });
    const copyPairs = [
      ["public-logs.html", "public-logs.html"],
      ["public-logs-notice.html", "public-logs-notice.html"],
      ["public-logs.chain.json", "public-logs.chain.json"],
      ["public-logs.payloads.json", "public-logs.payloads.json"],
      ["public-chain-keys.json", "public-chain-keys.json"],
      ["scripts/link-chain.js", join("scripts", "link-chain.js")],
      ["scripts/public-log-format.js", join("scripts", "public-log-format.js")],
      ["scripts/public-logs-view.js", join("scripts", "public-logs-view.js")],
    ];
    for (const [srcRel, dstRel] of copyPairs) {
      writeFileSync(join(out, dstRel), readFileSync(join(dataDir, srcRel)));
    }
    writeFileSync(join(out, "spec-link-chain.md"), readFileSync(join(repoRoot, "docs", "link-chain.md")));
    const readme = [
      "Public logs — self-contained verification copy",
      "",
      "Serve this folder over local HTTP (e.g. python -m http.server 8123) and open http://127.0.0.1:8123/public-logs.html.",
      "The page verifies chain signatures and payload hashes locally in the browser with public keys only.",
      "No private keys are included or needed. Nothing decrypts on the page.",
      "Chain head (if non-empty chain; genesis 64 zeros for empty chain): " + res.head,
      "All file SHA-256 checksums are in SHA256SUMS.txt.",
      "",
    ].join("\n");
    writeFileSync(join(out, "README.txt"), readme);
    const files = ["public-logs.html", "public-logs-notice.html", "public-logs.chain.json", "public-logs.payloads.json", "public-chain-keys.json", "scripts/link-chain.js", "scripts/public-log-format.js", "scripts/public-logs-view.js", "spec-link-chain.md", "README.txt"];
    const sums = files.map((f) => `${createHash("sha256").update(readFileSync(join(out, f))).digest("hex")}  ${f}`).join("\n") + "\n";
    writeFileSync(join(out, "SHA256SUMS.txt"), sums);
    console.log(`Self-contained handover bundle written to ${out}`);
  }

  console.log(`Public log chain OK: ${res.count} links, ${res.activeCount} active, ${res.withdrawnCount} withdrawn, head ${res.head}${release ? " (release checks passed)" : ""}`);
} catch (error) {
  console.error(`Public log verification error: ${error.message}`);
  process.exit(2);
}
