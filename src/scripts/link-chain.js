// Verifiable link records shared across Acta-Three and its SHA-1 siblings, and by log entries.
// Pure WebCrypto: SHA-256 for content and chain digests, Ed25519 for signatures.
// Runs unchanged in the browser and in Node 24+. Never invokes gpg, never decrypts, and the
// verify functions never accept private keys. Signing requires a private key passed in explicitly
// by a caller that already holds it; verification needs only public keys and the digest links.

export const LINK_SCHEMA = "acta-chain-link/1";
export const GENESIS_PREV = "0".repeat(64);

const HEX64 = /^[0-9a-f]{64}$/;
const KINDS = new Set(["code-transfer", "log-entry", "entry-ticket"]);

function toBytes(data) {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new Error("Expected string or bytes");
}

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToB64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function b64ToBytes(b64) {
  const bin = atob(b64.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Accepts an SPKI PEM string or bare base64 SPKI DER and returns bare base64 DER.
export function normalizePublicKey(pemOrB64) {
  if (typeof pemOrB64 !== "string" || !pemOrB64.trim()) return null;
  try {
    const der = b64ToBytes(pemOrB64);
    // Ed25519 SubjectPublicKeyInfo is exactly 44 bytes: fixed 12-byte header + 32-byte key.
    if (der.length !== 44) return null;
    const header = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];
    for (let i = 0; i < header.length; i++) if (der[i] !== header[i]) return null;
    return bytesToB64(der);
  } catch {
    return null;
  }
}

export async function contentSha256(data) {
  const digest = await crypto.subtle.digest("SHA-256", toBytes(data));
  return toHex(digest);
}

// Fixed field order — canonical form never depends on object insertion order.
export function canonicalCore(link) {
  return JSON.stringify({
    schema: link.schema,
    kind: link.kind,
    contentSha256: link.contentSha256,
    prevSha256: link.prevSha256,
    from: link.from,
    ref: link.ref,
    pubKey: link.pubKey,
  });
}

export async function linkDigest(link) {
  return contentSha256(JSON.stringify({
    schema: link.schema,
    kind: link.kind,
    contentSha256: link.contentSha256,
    prevSha256: link.prevSha256,
    from: link.from,
    ref: link.ref,
    pubKey: link.pubKey,
    signature: link.signature,
  }));
}

function trustedSet(trustedPublicKeys) {
  const list = Array.isArray(trustedPublicKeys)
    ? trustedPublicKeys.map((k) => [null, k])
    : Object.entries(trustedPublicKeys || {});
  const map = new Map();
  for (const [label, key] of list) {
    const norm = normalizePublicKey(key);
    if (norm) map.set(norm, label || `sha256:${norm.slice(0, 16)}`);
  }
  return map;
}

// Signing helper: privateKey is a WebCrypto private CryptoKey passed in by the caller that holds it.
export async function signLink({ kind, content, from, ref, prevSha256 = GENESIS_PREV }, keyPair) {
  if (!keyPair || !keyPair.privateKey || !keyPair.publicKey) throw new Error("keyPair with publicKey and privateKey required");
  if (!KINDS.has(kind)) throw new Error(`kind must be one of: ${[...KINDS].join(", ")}`);
  if (typeof from !== "string" || !from) throw new Error("from must be a non-empty string");
  if (typeof ref !== "string" || !ref) throw new Error("ref must be a non-empty string");
  if (!HEX64.test(prevSha256)) throw new Error("prevSha256 must be 64 lowercase hex characters");

  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey));
  const pubKey = bytesToB64(spki);
  const base = {
    schema: LINK_SCHEMA,
    kind,
    contentSha256: await contentSha256(content),
    prevSha256,
    from,
    ref,
    pubKey,
  };
  const signature = bytesToB64(new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, keyPair.privateKey, toBytes(canonicalCore(base)))));
  const link = { ...base, signature };
  return { ...link, linkDigest: await linkDigest(link) };
}

// Public-only verifier: `link` is the record object (ignore any extra convenience fields like linkDigest);
// `trustedPublicKeys` is an array of public keys (PEM/base64) or { label: publicKey } object.
// Only ever imports keys for `verify` usage — never imports or touches private keys.
export async function verifyLink(link, trustedPublicKeys) {
  try {
    if (!link || typeof link !== "object") return { ok: false, why: "link is not an object" };
    if (link.schema !== LINK_SCHEMA) return { ok: false, why: "unknown schema" };
    if (!KINDS.has(link.kind)) return { ok: false, why: "invalid kind" };
    if (!HEX64.test(link.contentSha256 || "") || !HEX64.test(link.prevSha256 || "")) return { ok: false, why: "malformed hex digests" };
    if (typeof link.from !== "string" || !link.from || typeof link.ref !== "string" || !link.ref) return { ok: false, why: "missing from/ref" };
    const normKey = normalizePublicKey(link.pubKey || "");
    if (!normKey) return { ok: false, why: "pubKey is not an Ed25519 SPKI key" };

    const trusted = trustedSet(trustedPublicKeys);
    if (!trusted.has(normKey)) return { ok: false, why: "signer public key is not in the trusted public keys list" };

    const core = canonicalCore({ ...link, pubKey: normKey });
    const key = await crypto.subtle.importKey("spki", b64ToBytes(normKey), { name: "Ed25519" }, false, ["verify"]);
    const sigOk = await crypto.subtle.verify({ name: "Ed25519" }, key, b64ToBytes(link.signature || ""), toBytes(core));
    if (!sigOk) return { ok: false, why: "signature does not verify for this content" };
    return { ok: true, digest: await linkDigest({ ...link, pubKey: normKey }), signer: trusted.get(normKey) };
  } catch (error) {
    return { ok: false, why: `verification error: ${error.message}` };
  }
}

// Verifies an ordered sequence of links: signature + trusted signer + unbroken prevSha256 chain.
export async function verifyChain(links, trustedPublicKeys, { expectedPrev = GENESIS_PREV, previousLink = null } = {}) {
  if (!Array.isArray(links)) return { ok: false, why: "chain must be an array", count: 0, head: expectedPrev };
  let prev = previousLink ? await linkDigest(previousLink) : expectedPrev;
  let head = prev;
  const signers = [];
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (link.prevSha256 !== prev) {
      return { ok: false, why: `link ${i} prevSha256 does not match the previous link's digest (chain broken at index ${i})`, count: i, head, signers };
    }
    const v = await verifyLink(link, trustedPublicKeys);
    if (!v.ok) return { ok: false, why: `link ${i} failed verification: ${v.why}`, count: i, head, signers };
    prev = v.digest;
    head = v.digest;
    signers.push(v.signer);
  }
  return { ok: true, count: links.length, head, signers };
}

// Pre-application check for a cross-repo transfer: the patch bytes must be exactly what was signed,
// and (if given) the link must follow `previousLink` in the chain and pass signature verification.
export async function verifyCodeTransfer({ link, patch, trustedPublicKeys, previousLink = null, expectedPrev = GENESIS_PREV }) {
  const actualContent = await contentSha256(patch);
  if (actualContent !== link.contentSha256) {
    return { ok: false, why: "patch bytes do not match the signed contentSha256 (patch changed after signing)", contentMatches: false };
  }
  const v = await verifyLink(link, trustedPublicKeys);
  if (!v.ok) return { ok: false, why: v.why, contentMatches: true };
  const prev = previousLink ? await linkDigest(previousLink) : expectedPrev;
  if (link.prevSha256 !== prev) return { ok: false, why: "transfer link does not attach to the expected previous link in the chain", contentMatches: true };
  return { ok: true, signer: v.signer, contentMatches: true, digest: v.digest };
}
