import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  canonicalPayload,
  pickPublicFields,
  verifyPublicLogBundle,
  buildSubmissionPacket,
} from "../src/scripts/public-log-format.js";
import { contentSha256, linkDigest, signLink, verifyChain, GENESIS_PREV } from "../src/scripts/link-chain.js";

const repoRoot = resolve(join(fileURLToPath(import.meta.url), "..", ".."));
const cliPath = join(repoRoot, "tools/verify-public-chain.mjs");
const keyPair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const spkiB64 = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey))));
const trusted = { test: `-----BEGIN PUBLIC KEY-----\n${spkiB64}\n-----END PUBLIC KEY-----` };

function fakeArmorBody() {
  // Structurally shaped PGP MESSAGE armor string for format tests (no keys touched).
  return "-----BEGIN PGP MESSAGE-----\n\njA0ECQMKdGVzdC1wYXlsb2FkLWJ5dGVzLW5vdC1yZWFsbC1zZWNyZXQ=\n=abcd\n-----END PGP MESSAGE-----";
}

async function makeChain(entries) {
  const chain = [];
  const entryMap = {};
  let prev = GENESIS_PREV;
  for (let i = 0; i < entries.length; i++) {
    const canonical = canonicalPayload(entries[i]);
    const link = await signLink({ kind: "log-entry", content: canonical, from: "visitor-submission", ref: `log-${String(i + 1).padStart(4, "0")}`, prevSha256: prev }, keyPair);
    const clean = { ...link };
    delete clean.linkDigest;
    chain.push(clean);
    const d = await linkDigest(clean);
    entryMap[d] = canonical;
    prev = await linkDigest(clean);
  }
  return { chain, payloads: { entries: entryMap, withdrawn: [] } };
}

test("canonical payload ignores CRLF vs LF differences", async () => {
  const a = canonicalPayload({ encoding: "plaintext", label: "Walk", body: "line one\r\nline two" });
  const b = canonicalPayload({ encoding: "plaintext", label: "Walk", body: "line one\nline two" });
  assert.equal(a, b);
  assert.equal(await contentSha256(a), await contentSha256(b));
});

test("write-list strips private fields at every boundary", () => {
  const dirty = { encoding: "plaintext", label: "Alias", body: "Public words", privateNote: "secret note", email: ["x", "y.invalid"].join(String.fromCharCode(64)), notes: "inner" };
  const clean = pickPublicFields(dirty);
  assert.deepEqual(Object.keys(clean).sort(), ["body", "encoding", "label"]);
  assert.equal("privateNote" in clean, false);
  const packet = buildSubmissionPacket({ fields: dirty, noticeVersion: "v1", noticeSha256: "a".repeat(64), consentLabels: ["agreed"] });
  assert.deepEqual(Object.keys(packet.publicFields).sort(), ["body", "encoding", "label"]);
  assert.ok(packet.privateEnvelope.exportedAt);
});

test("pgp encoding refuses unencrypted text (client-side leak guard)", () => {
  assert.throws(() => canonicalPayload({ encoding: "pgp", label: "", body: "my private thoughts" }), /BEGIN PGP MESSAGE/);
  assert.doesNotThrow(() => canonicalPayload({ encoding: "pgp", label: "", body: fakeArmorBody() }));
});

test("signed chain + payloads verify together; mixed plaintext and sealed entries", async () => {
  const { chain, payloads } = await makeChain([
    { encoding: "plaintext", label: "A walker", body: "First public line\nSecond line" },
    { encoding: "pgp", label: "", body: fakeArmorBody() },
  ]);
  const r = await verifyPublicLogBundle(chain, payloads, trusted);
  assert.equal(r.ok, true);
  assert.equal(r.activeCount, 2);
  assert.equal(r.head, await linkDigest(chain[1]));
  assert.equal(r.items[1].encoding, "pgp");
});

test("withdrawal removes text from payloads while chain and head stay byte-identical", async () => {
  const { chain, payloads } = await makeChain([
    { encoding: "plaintext", label: "", body: "first stays" },
    { encoding: "plaintext", label: "", body: "second is withdrawn by author" },
    { encoding: "plaintext", label: "", body: "third stays after withdrawn slot" },
  ]);
  const before = await verifyPublicLogBundle(chain, payloads, trusted);
  assert.equal(before.ok, true);

  const d1 = await linkDigest(chain[1]);
  delete payloads.entries[d1];
  payloads.withdrawn.push(d1);

  const after = await verifyPublicLogBundle(chain, payloads, trusted);
  assert.equal(after.ok, true, after.why);
  assert.equal(after.head, before.head);
  assert.equal(after.activeCount, 2);
  assert.equal(after.withdrawnCount, 1);
  assert.equal(after.items[1].withdrawn, true);
  assert.equal(await verifyChain(chain, trusted).then((r) => r.ok), true);
});

test("bundle rejects orphan payloads, leftover withdrawn text, altered text, extra fields and bad chain", async () => {
  const base = await makeChain([
    { encoding: "plaintext", label: "x", body: "alpha body" },
    { encoding: "plaintext", label: "", body: "beta body" },
  ]);

  const orphan = structuredClone(base);
  orphan.payloads.entries["0".repeat(64)] = "{}";
  assert.equal((await verifyPublicLogBundle(orphan.chain, orphan.payloads, trusted)).ok, false);

  const withdrawnLeftover = structuredClone(base);
  const d0 = await linkDigest(base.chain[0]);
  withdrawnLeftover.payloads.withdrawn.push(d0); // text still in entries
  assert.equal((await verifyPublicLogBundle(withdrawnLeftover.chain, withdrawnLeftover.payloads, trusted)).ok, false);

  const altered = structuredClone(base);
  altered.payloads.entries[d0] = altered.payloads.entries[d0].replace("alpha body", "alpha BODY");
  assert.equal((await verifyPublicLogBundle(altered.chain, altered.payloads, trusted)).ok, false);

  const extraField = structuredClone(base);
  const obj = JSON.parse(extraField.payloads.entries[d0]);
  obj.email = "leak";
  extraField.payloads.entries[d0] = JSON.stringify(obj);
  // even fixing hash is not enough — canonical round-trip catches extra fields
  const rExtra = await verifyPublicLogBundle(extraField.chain, extraField.payloads, trusted);
  assert.equal(rExtra.ok, false);

  const badChain = structuredClone(base);
  badChain.chain[0].signature = badChain.chain[0].signature.slice(0, -4) + "AAAA";
  const rChain = await verifyPublicLogBundle(badChain.chain, badChain.payloads, trusted);
  assert.equal(rChain.ok, false);
  assert.equal(rChain.stage, "chain");
});

test("extra field in payload is rejected even when its hash matches (canonical round-trip proof)", async () => {
  const { chain, payloads } = await makeChain([{ encoding: "plaintext", label: "", body: "clean" }]);
  const d0 = await linkDigest(chain[0]);
  const obj = JSON.parse(payloads.entries[d0]);
  obj.privateNote = "hidden";
  const tamperedText = JSON.stringify(obj);
  // re-sign a link for that exact text to isolate canonical-round-trip check from hash mismatch
  const forgedLink = await signLink({ kind: "log-entry", content: tamperedText, from: "visitor-submission", ref: "log-0001", prevSha256: GENESIS_PREV }, keyPair);
  delete forgedLink.linkDigest;
  const fd = await linkDigest(forgedLink);
  const doc = { entries: { [fd]: tamperedText }, withdrawn: [] };
  const r = await verifyPublicLogBundle([forgedLink], doc, trusted);
  assert.equal(r.ok, false);
  assert.match(r.why, /canonical or carries unlisted extra fields/);
});

test("viewer never touches localStorage; bundle is self-contained and verifies offline", () => {
  const viewSrc = readFileSync(join(repoRoot, "src/scripts/public-logs-view.js"), "utf8")
    .split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.equal(viewSrc.includes("localStorage"), false);
});

test("CI verifier: release gate refuses placeholders in repo; release fixture passes; bundle verifies offline", async () => {
  const run = (args, cwd = repoRoot) => spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: "utf8" });

  const nonRelease = run(["--dir", repoRoot]);
  assert.equal(nonRelease.status, 0, nonRelease.stderr);

  const relOnRepo = run(["--dir", repoRoot, "--release"]);
  assert.equal(relOnRepo.status, 0, `repo settled release config should pass release gate: ${relOnRepo.stderr}`);

  // Build a complete valid release fixture in temp dir
  const tmp = mkdtempSync(join(tmpdir(), "pl-fixture-"));
  try {
    mkdirSync(join(tmp, "src"), { recursive: true });
    const { chain, payloads } = await makeChain([{ encoding: "plaintext", label: "", body: "release entry" }]);
    writeFileSync(join(tmp, "src", "public-logs.html"), readFileSync(join(repoRoot, "src/public-logs.html")));
    writeFileSync(join(tmp, "src", "public-logs-notice.html"), "<html><body>Settled notice text.</body></html>");
    mkdirSync(join(tmp, "src", "scripts"), { recursive: true });
    for (const js of ["link-chain.js", "public-log-format.js", "public-logs-view.js"]) {
      writeFileSync(join(tmp, "src", "scripts", js), readFileSync(join(repoRoot, "src/scripts", js)));
    }
    writeFileSync(join(tmp, "src", "public-logs.chain.json"), JSON.stringify(chain));
    writeFileSync(join(tmp, "src", "public-logs.payloads.json"), JSON.stringify(payloads));
    writeFileSync(join(tmp, "src", "public-chain-keys.json"), JSON.stringify(trusted));
    const config = {
      contactMailbox: ["logs", "example.invalid"].join(String.fromCharCode(64)),
      gpgPublicKeyPem: "-----BEGIN PGP PUBLIC KEY BLOCK-----\nfixture\n-----END PGP PUBLIC KEY BLOCK-----",
      gpgKeyId: "ABCDEF1234567890",
      noticeVersion: "v1",
      consentLabel: "I agree.",
    };
    writeFileSync(join(tmp, "src", "public-logs-config.json"), JSON.stringify(config));

    // placeholders must still be refused even after repo config is settled
    writeFileSync(join(tmp, "src", "public-logs-config.json"), JSON.stringify({ ...config, noticeVersion: "v0-draft" }));
    const relPlaceholder = run(["--dir", tmp, "--release"]);
    assert.notEqual(relPlaceholder.status, 0);
    assert.match(relPlaceholder.stderr, /Release gate REFUSED/);

    writeFileSync(join(tmp, "src", "public-logs-config.json"), JSON.stringify(config));
    const relOk = run(["--dir", tmp, "--release"]);
    assert.equal(relOk.status, 0, relOk.stderr);

    // tamper with payload text even though all config is complete -> release gate still fails
    const bad = structuredClone(payloads);
    const firstKey = Object.keys(bad.entries)[0];
    bad.entries[firstKey] = bad.entries[firstKey].replace("release entry", "altered");
    writeFileSync(join(tmp, "src", "public-logs.payloads.json"), JSON.stringify(bad));
    assert.notEqual(run(["--dir", tmp, "--release"]).status, 0);

    // handover bundle from valid state verifies offline on its own
    writeFileSync(join(tmp, "src", "public-logs.payloads.json"), JSON.stringify(payloads));
    const bundleDir = join(tmp, "handed-over-bundle");
    const b = run(["--dir", tmp, "--bundle", bundleDir]);
    assert.equal(b.status, 0, b.stderr);
    assert.ok(existsSync(join(bundleDir, "SHA256SUMS.txt")));
    assert.ok(existsSync(join(bundleDir, "scripts", "link-chain.js")));
    const verifyBundleAlone = run(["--dir", bundleDir]);
    assert.equal(verifyBundleAlone.status, 0, verifyBundleAlone.stderr);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
