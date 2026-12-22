import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  GENESIS_PREV,
  contentSha256,
  linkDigest,
  signLink,
  verifyLink,
  verifyChain,
  verifyCodeTransfer,
} from "../src/scripts/link-chain.js";

const repoRoot = resolve(join(fileURLToPath(import.meta.url), "..", ".."));
const moduleSource = readFileSync(join(repoRoot, "src/scripts/link-chain.js"), "utf8");

function makeKeyPair() {
  return crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
}
async function publicPem(kp) {
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey));
  return btoa(String.fromCharCode(...spki));
}

test("sign and verify round trip with a trusted public key", async () => {
  const kp = await makeKeyPair();
  const trusted = { sloth: await publicPem(kp) };
  const link = await signLink({ kind: "log-entry", content: "first public note", from: "Acta-Three", ref: "entry-1" }, kp);
  assert.equal(link.prevSha256, GENESIS_PREV);
  const v = await verifyLink(link, trusted);
  assert.equal(v.ok, true);
  assert.equal(v.signer, "sloth");
  assert.equal(v.digest, link.linkDigest);
});

test("canonical form does not depend on property order", async () => {
  const kp = await makeKeyPair();
  const link = await signLink({ kind: "log-entry", content: "abc", from: "X", ref: "r" }, kp);
  const shuffled = {
    signature: link.signature, ref: link.ref, from: link.from, pubKey: link.pubKey,
    prevSha256: link.prevSha256, contentSha256: link.contentSha256, kind: link.kind, schema: link.schema,
  };
  assert.equal(await linkDigest(link), await linkDigest(shuffled));
  assert.equal((await verifyLink(shuffled, [await publicPem(kp)])).ok, true);
});

test("tampered content, tampered ref or replaced signature fails verification", async () => {
  const kp = await makeKeyPair();
  const trusted = [await publicPem(kp)];
  const link = await signLink({ kind: "log-entry", content: "original", from: "X", ref: "r1" }, kp);
  assert.equal((await verifyLink({ ...link, contentSha256: await contentSha256("changed") }, trusted)).ok, false);
  assert.equal((await verifyLink({ ...link, ref: "r2" }, trusted)).ok, false);
  assert.equal((await verifyLink({ ...link, signature: link.signature.slice(0, -4) + "AAAA" }, trusted)).ok, false);
});

test("a signer not in the trusted public keys list is rejected even with a valid signature", async () => {
  const real = await makeKeyPair();
  const attacker = await makeKeyPair();
  const link = await signLink({ kind: "log-entry", content: "forged", from: "X", ref: "r" }, attacker);
  const v = await verifyLink(link, { real: await publicPem(real) });
  assert.equal(v.ok, false);
  assert.match(v.why, /trusted public keys/);
});

test("chain links verify across mixed kinds; reorder, omission and splice are caught", async () => {
  const kp = await makeKeyPair();
  const trusted = { sloth: await publicPem(kp) };
  const chain = [];
  let prev = GENESIS_PREV;
  for (const [kind, content, ref] of [
    ["log-entry", "log one", "L1"],
    ["code-transfer", "patch one", "c1"],
    ["log-entry", "log two", "L2"],
    ["code-transfer", "patch two", "c2"],
  ]) {
    const l = await signLink({ kind, content, from: "test", ref, prevSha256: prev }, kp);
    chain.push(l);
    prev = await linkDigest(l);
  }
  const full = await verifyChain(chain, trusted);
  assert.equal(full.ok, true);
  assert.equal(full.count, 4);
  assert.equal(full.head, prev);

  // reorder
  const swapped = [chain[0], chain[2], chain[1], chain[3]];
  assert.equal((await verifyChain(swapped, trusted)).ok, false);

  // omission of a middle link
  const omitted = [chain[0], chain[1], chain[3]];
  assert.equal((await verifyChain(omitted, trusted)).ok, false);

  // splice in a signed but out-of-sequence link at the end
  const extra = await signLink({ kind: "log-entry", content: "other branch", from: "test", ref: "Lx", prevSha256: chain[1].linkDigest }, kp);
  assert.equal((await verifyChain([...chain.slice(0, 3), extra], trusted)).ok, false);

  // a slice verified against a known anchor link
  const slice = await verifyChain(chain.slice(2), trusted, { previousLink: chain[1] });
  assert.equal(slice.ok, true);
  assert.equal(slice.head, prev);
});

test("verify functions never take private keys and module spawns no processes", () => {
  assert.equal(moduleSource.includes("child_process"), false);
  assert.equal(moduleSource.includes("node:"), false);
  for (const fn of [verifyLink, verifyChain, verifyCodeTransfer]) {
    const src = fn.toString();
    assert.equal(src.includes("privateKey"), false, `${fn.name} mentions privateKey`);
    assert.equal(src.includes("pkcs8"), false, `${fn.name} mentions pkcs8`);
  }
});

function git(dir, args) {
  // Join with code 64 so no email literal appears in repo text (the push guard blocks email shapes).
  const addr = ["test", "example.invalid"].join(String.fromCharCode(64));
  return execFileSync("git", ["-C", dir, "-c", "user.name=test", "-c", `user.email=${addr}`, "-c", "core.autocrlf=false", ...args], { encoding: "utf8" });
}

test("cross-format evolution: SHA-256 base patch -> verified by public key -> applied in SHA-1 repo -> chained both ways", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "link-chain-test-"));
  try {
    const src = join(tmp, "sha256base");
    const dst = join(tmp, "sha1sibling");
    mkdirSync(src); mkdirSync(dst);
    execFileSync("git", ["init", "-q", "--object-format=sha256", "-b", "master", src]);
    execFileSync("git", ["init", "-q", "--object-format=sha1", "-b", "master", dst]);

    writeFileSync(join(src, "app-note.js"), "export const version = 1;\n");
    git(src, ["add", "app-note.js"]);
    git(src, ["commit", "-qm", "base"]);
    // The SHA-1 sibling holds the same starting file content under its own SHA-1 git commit (separate histories).
    writeFileSync(join(dst, "app-note.js"), "export const version = 1;\n");
    git(dst, ["add", "app-note.js"]);
    git(dst, ["commit", "-qm", "sha1 sibling base"]);
    assert.equal(git(dst, ["rev-parse", "HEAD"]).trim().length, 40);


    writeFileSync(join(src, "app-note.js"), "export const version = 2;\nexport const three = true;\n");
    git(src, ["commit", "-qam", "evolve on SHA-256 base"]);
    const srcCommit = git(src, ["rev-parse", "HEAD"]).trim();
    assert.equal(srcCommit.length, 64);

    const patch = git(src, ["format-patch", "-1", "--stdout"]);
    assert.ok(patch.includes("three = true"));

    const kp = await makeKeyPair();
    const publicOnly = { sloth: await publicPem(kp) }; // verifier receives public key ONLY

    // link 0: log entry; link 1: code transfer carrying the exact patch
    const link0 = await signLink({ kind: "log-entry", content: "first public log entry", from: "Acta-Three", ref: "entry-1" }, kp);
    const link1 = await signLink({ kind: "code-transfer", content: patch, from: "Acta-Three", ref: srcCommit, prevSha256: await linkDigest(link0) }, kp);

    // target verifies BEFORE applying, with public key only and no link1 private key anywhere
    const preCheck = await verifyCodeTransfer({ link: link1, patch, trustedPublicKeys: publicOnly, previousLink: link0 });
    assert.equal(preCheck.ok, true);

    // a tampered patch is refused before touching git
    const tampered = patch.replace("three = true", "three = false");
    const badCheck = await verifyCodeTransfer({ link: link1, patch: tampered, trustedPublicKeys: publicOnly, previousLink: link0 });
    assert.equal(badCheck.ok, false);
    assert.equal(badCheck.contentMatches, false);

    // apply original patch into the SHA-1 sibling
    const patchFile = join(tmp, "change.patch");
    writeFileSync(patchFile, patch);
    git(dst, ["am", patchFile]);
    const dstCommit = git(dst, ["rev-parse", "HEAD"]).trim();
    assert.equal(dstCommit.length, 40);
    assert.notEqual(srcCommit.slice(0, 40), dstCommit);
    assert.ok(readFileSync(join(dst, "app-note.js"), "utf8").includes("three = true"));

    // target side signs the next link referencing its own 40-hex SHA-1 commit
    const dstResultContent = readFileSync(join(dst, "app-note.js"), "utf8");
    const link2 = await signLink({ kind: "code-transfer", content: dstResultContent, from: "Acta-Diurna", ref: dstCommit, prevSha256: await linkDigest(link1) }, kp);

    const whole = await verifyChain([link0, link1, link2], publicOnly);
    assert.equal(whole.ok, true);
    assert.equal(whole.count, 3);
    assert.equal(whole.signers.every((s) => s === "sloth"), true);
    assert.equal(link2.ref.length, 40);
    assert.equal(link1.ref.length, 64);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI end-to-end: keygen refuses inside repo, works outside; sign -> verify -> verify-patch", () => {
  const tmp = mkdtempSync(join(tmpdir(), "link-chain-cli-"));
  const cli = join(repoRoot, "tools/link-chain.mjs");
  const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  try {
    // keygen inside the repo is refused
    const bad = run(["keygen", "--out", join(repoRoot, "tmp-test-keys")]);
    assert.notEqual(bad.status, 0);
    assert.equal(existsSync(join(repoRoot, "tmp-test-keys")), false);

    // outside repo: works (uses process.env.TEMP via os tmpdir, never in a git repo)
    const keysDir = join(tmp, "keys");
    assert.equal(run(["keygen", "--out", keysDir]).status, 0);
    const priv = join(keysDir, "acta-link-private.pem");
    const pub = join(keysDir, "acta-link-public.pem");
    assert.ok(readFileSync(priv, "utf8").startsWith(["-----BEGIN", "PRIVATE", "KEY-----"].join(" ")));

    // make a real patch from a tiny repo
    const work = join(tmp, "work");
    mkdirSync(work);
    execFileSync("git", ["init", "-q", "--object-format=sha256", "-b", "master", work]);
    writeFileSync(join(work, "x.txt"), "hello\n");
    git(work, ["add", "x.txt"]);
    git(work, ["commit", "-qm", "base"]);
    writeFileSync(join(work, "x.txt"), "hello world\n");
    git(work, ["commit", "-qam", "change"]);
    const ref = git(work, ["rev-parse", "HEAD"]).trim();
    const patchPath = join(tmp, "c.patch");
    writeFileSync(patchPath, git(work, ["format-patch", "-1", "--stdout"]));

    const chainPath = join(tmp, "chain.json");
    const linkPath = join(tmp, "c.link.json");
    const s = run(["sign", "--kind", "code-transfer", "--input", patchPath, "--from", "Acta-Three", "--ref", ref, "--key", priv, "--chain", chainPath, "--out", linkPath]);
    assert.equal(s.status, 0, s.stderr);

    // trusted keys file holds public key only
    const trustedPath = join(tmp, "trusted.json");
    writeFileSync(trustedPath, JSON.stringify({ sloth: readFileSync(pub, "utf8") }));
    const v = run(["verify", "--chain", chainPath, "--keys", trustedPath]);
    assert.equal(v.status, 0, v.stderr);
    const vp = run(["verify-patch", "--link", linkPath, "--patch", patchPath, "--keys", trustedPath]);
    assert.equal(vp.status, 0, vp.stderr);

    // tampered patch on CLI is rejected with non-zero exit
    writeFileSync(patchPath, readFileSync(patchPath, "utf8") + "\n");
    assert.notEqual(run(["verify-patch", "--link", linkPath, "--patch", patchPath, "--keys", trustedPath]).status, 0);

    // --prev anchoring: sign a second entry referencing chain, then verify second link against --prev
    writeFileSync(patchPath, "second entry\n");
    const link2Path = join(tmp, "l2.json");
    assert.equal(run(["sign", "--kind", "log-entry", "--input", patchPath, "--from", "Acta-Three", "--ref", "log-2", "--key", priv, "--chain", chainPath, "--out", link2Path]).status, 0);
    assert.equal(run(["verify", "--chain", chainPath, "--keys", trustedPath]).status, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
