// Format and public-only verification for public logs (separate chain from payloads so entries can
// be withdrawn without breaking the chain). Pure WebCrypto; runs in browser and Node 24+.

import { GENESIS_PREV, contentSha256, linkDigest, verifyChain } from "./link-chain.js";

export const ENCODINGS = new Set(["plaintext", "pgp"]);

export function normalizeNewlines(value) {
  return String(value ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

// Write-list: ONLY encoding, label and body can ever pass into a public payload.
export function pickPublicFields(raw) {
  return {
    encoding: String(raw?.encoding ?? ""),
    label: normalizeNewlines(raw?.label ?? "").trim(),
    body: normalizeNewlines(raw?.body ?? ""),
  };
}

// Fixed key order: encoding, label, body — exact JSON string stored in payloads.entries and hashed by contentSha256.
export function canonicalPayload(fields) {
  const f = pickPublicFields(fields);
  if (!ENCODINGS.has(f.encoding)) throw new Error("encoding must be plaintext or pgp");
  if (!f.body.trim()) throw new Error("body must not be empty");
  if (f.encoding === "pgp") {
    const t = f.body.trim();
    if (!t.startsWith("-----BEGIN PGP MESSAGE-----") || !t.endsWith("-----END PGP MESSAGE-----")) {
      throw new Error("pgp entry must contain complete -----BEGIN PGP MESSAGE----- armor, not unencrypted text");
    }
  }
  return JSON.stringify({ encoding: f.encoding, label: f.label, body: f.body });
}

export async function payloadDigest(fields) {
  return contentSha256(canonicalPayload(fields));
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export async function verifyPublicLogBundle(chain, payloadsDoc, trustedKeys) {
  if (!Array.isArray(chain)) return { ok: false, why: "chain is not an array", stage: "chain" };
  if (!isPlainObject(payloadsDoc) || !isPlainObject(payloadsDoc.entries) || !Array.isArray(payloadsDoc.withdrawn)) {
    return { ok: false, why: "payloads document must have { entries: {}, withdrawn: [] }", stage: "payloads" };
  }
  const chainResult = await verifyChain(chain, trustedKeys, { expectedPrev: GENESIS_PREV });
  if (!chainResult.ok) return { ok: false, why: chainResult.why, stage: "chain" };

  const entries = payloadsDoc.entries;
  const withdrawnList = payloadsDoc.withdrawn;
  const withdrawnSet = new Set(withdrawnList);
  if (withdrawnSet.size !== withdrawnList.length) return { ok: false, why: "duplicate digests in withdrawn list", stage: "payloads" };

  const chainDigestSet = new Set();
  for (const link of chain) {
    if (link.kind !== "log-entry") return { ok: false, why: `public log chain contains non log-entry link (kind=${link.kind})`, stage: "chain" };
    chainDigestSet.add(await linkDigest(link));
  }

  for (const key of Object.keys(entries)) {
    if (!chainDigestSet.has(key)) return { ok: false, why: `payload without a matching link in chain (digest ${key.slice(0, 12)}…)`, stage: "payloads" };
  }
  for (const w of withdrawnSet) {
    if (!chainDigestSet.has(w)) return { ok: false, why: `withdrawn digest without a matching link in chain (${w.slice(0, 12)}…)`, stage: "payloads" };
    if (Object.prototype.hasOwnProperty.call(entries, w)) return { ok: false, why: `withdrawn entry still holds text in entries (${w.slice(0, 12)}…)`, stage: "payloads" };
  }

  const items = [];
  let activeCount = 0;
  let withdrawnCount = 0;
  for (let i = 0; i < chain.length; i++) {
    const link = chain[i];
    const d = await linkDigest(link);
    if (withdrawnSet.has(d)) {
      withdrawnCount++;
      items.push({ index: i, ref: link.ref, digest: d, withdrawn: true });
      continue;
    }
    const payloadText = entries[d];
    if (typeof payloadText !== "string") return { ok: false, why: `no payload text for non-withdrawn link ${i} (${link.ref})`, stage: "payloads" };
    const actual = await contentSha256(payloadText);
    if (actual !== link.contentSha256) {
      return { ok: false, why: `payload ${i} (${link.ref}) does not match signed contentSha256 — text changed after signing`, stage: "payloads" };
    }
    let parsed;
    try { parsed = JSON.parse(payloadText); } catch { return { ok: false, why: `payload ${i} is not valid JSON`, stage: "payloads" }; }
    try {
      // Canonical round-trip also proves NO extra fields exist beyond encoding/label/body.
      if (canonicalPayload(parsed) !== payloadText) return { ok: false, why: `payload ${i} is not canonical or carries unlisted extra fields`, stage: "payloads" };
    } catch (error) {
      return { ok: false, why: `payload ${i} invalid: ${error.message}`, stage: "payloads" };
    }
    activeCount++;
    items.push({ index: i, ref: link.ref, digest: d, withdrawn: false, encoding: parsed.encoding, label: parsed.label, body: parsed.body });
  }

  return {
    ok: true,
    head: chainResult.head,
    count: chain.length,
    activeCount,
    withdrawnCount,
    items,
  };
}

// Builds the file a visitor mails: publicFields is the write-list payload (only this can be published);
// privateEnvelope is correspondence proof for the review mailbox ONLY and never enters repo JSON.
export function buildSubmissionPacket({ fields, noticeVersion, noticeSha256, consentLabels }) {
  const canonical = canonicalPayload(fields); // throws early on invalid/unencrypted pgp entries
  return {
    packetVersion: 1,
    publicFields: JSON.parse(canonical),
    privateEnvelope: {
      noticeVersion: String(noticeVersion ?? ""),
      noticeSha256: String(noticeSha256 ?? ""),
      consentLabels: Array.isArray(consentLabels) ? consentLabels.map(String) : [],
      exportedAt: new Date().toISOString(),
    },
  };
}
