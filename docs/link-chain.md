# The chain link format (`acta-chain-link/1`)

*Written 2026-12-22 by Sloth and Qoder for Acta-Three and its two siblings. Plain
facts about the format and why it is shaped this way.*

*(Dated note, 2026-12-22: this copy was re-based the same day the format was
written, while checking an outside summary of the byte format. The earlier text
is retired at
[Older Builds/Older Docs/link-chain-2026-12-22.md](../Older%20Builds/Older%20Docs/link-chain-2026-12-22.md),
where its sentences stay intact — including the "all nine fields" miscount in
the Link digest section. The correction here: `linkDigest` covers **eight**
fields, which the field table and `src/scripts/link-chain.js` always showed.
Two clarifications were added below: the canonical field order is enforced by
the serializer, and verification normalizes `pubKey` before hashing or signing.)*

## What it is for

Acta-Three is a SHA-256 repository. Acta Diurna and Acta-Diurnas are SHA-1
repositories. Git cannot push, fetch, merge or share object ancestry between
SHA-1 and SHA-256 repositories — that refusal is what keeps their git histories
separate, and it also means git's own parent-commit hashes cannot link them.

So the chain that links versions across repositories — and the chain of
entries in a public log — lives **above** git's object hashes, in signed records
carried alongside what crosses.

Verification is **public-only, like a TPM's public attestations**: checking a
chain requires public keys and SHA-256 digests only. The verifier never
decrypts, never loads private keys and never invokes GnuPG or `gpg-agent`. A
verifier that cannot open the secrets can never be compelled, tricked or leaked
into exposing them.

It checks **integrity, order and signer identity**. It is not moderation of what
people write, and it does not prove that a log entry is non-sensitive — that
boundary is kept separately by GPG encryption of sensitive payloads and the
push-guard content rules.

## Three roles, kept distinct

1. **GPG (OpenPGP)** encrypts sensitive payload text to a recipient's public
   key. Anyone can write ciphertext to that public key; only the holder of the
   matching private key can read it. The guard never decrypts.
2. **SHA-256** fingerprints content (`contentSha256`) and links records into an
   ordered chain (`prevSha256`). SHA-256 here is a content digest — it is never
   used to hide sensitive text (hashing is not encryption).
3. **Ed25519** signs link records so anyone holding the signer's **public key**
   can verify that the link was made by that signer and has not been altered.

All three digest and signature operations in `src/scripts/link-chain.js` use
WebCrypto (`crypto.subtle`), which runs identically in browsers and in Node 24+.

## Link record

A link is a JSON object:

| field | type | meaning |
| --- | --- | --- |
| `schema` | `"acta-chain-link/1"` | format tag |
| `kind` | `"code-transfer"` or `"log-entry"` | which level the link belongs to; same grammar for both |
| `contentSha256` | 64 lowercase hex | SHA-256 of the exact bytes being linked (patch bytes for a code transfer; the exact entry bytes for a log entry) |
| `prevSha256` | 64 lowercase hex | `linkDigest` of the previous link in the chain, or the genesis value `000…000` (64 zeros) for the first |
| `from` | string | origin label or repository URL of the source (e.g. `Acta-Three`, or a full `https://github.com/…` URL) |
| `ref` | string | source reference: source commit hash (40 hex for SHA-1, 64 hex for SHA-256 — both accepted) or a log entry ID |
| `pubKey` | base64 string | signer's **public** key as SPKI DER (44 bytes for Ed25519) |
| `signature` | base64 string | Ed25519 signature over the canonical core bytes below |

### Canonical core bytes

`signature` signs the UTF-8 encoding of this exact JSON string — keys in this
fixed order, no spaces, no `signature` field:

```text
{"schema":…,"kind":…,"contentSha256":…,"prevSha256":…,"from":…,"ref":…,"pubKey":…}
```

`src/scripts/link-chain.js` builds this in `canonicalCore(link)` for both
signing and verification so the two never drift. The serializer writes each
field explicitly, so the canonical order is enforced and never depends on how
the link object was built or on the order fields appear in a chain file.

Verification normalizes `pubKey` before rebuilding these bytes, so the signed
and hashed form always uses the normalized key even if a file stores it
differently.

### Link digest and chain linkage

`linkDigest(link)` is the lowercase hex SHA-256 of the JSON of the **whole link**
(all eight fields, in the same fixed order as above plus `"signature"` last),
covering `pubKey` and `signature` as well as content. Because each link's
`prevSha256` equals the previous link's `linkDigest`, changing, reordering or
removing a link — or swapping its signature — breaks every link after it.

A chain head is the `linkDigest` of the last link (`GENESIS_PREV` for an empty
chain). Two parties comparing chain heads know whether they hold the same chain
without exchanging its history; `verifyChain` also accepts `previousLink` (or
`expectedPrev`) so a chain **slice** can be verified against a known anchor.

## Root of trust: trusted public keys

`verifyLink` and `verifyChain` take a list or label→key map of **trusted public
keys**. A link only passes if its signature verifies **and** its `pubKey` is in
that trusted set — otherwise anyone could sign with a freshly made key of their
own. Whoever maintains the repository or guard keeps that trusted list (public
keys are not secret). Private keys live only with the signer, outside
repositories; `tools/link-chain.mjs` refuses to write a private key inside the
Acta-Three repository and only touches file paths given to it.

## Cross-format transfer flow (patches with chain links)

Nothing here uses `git pull` across formats. Content crosses as patches, and the
chain records provenance explicitly:

1. **Source side** (say Acta-Three, SHA-256) commits work. Its commit hash is 64
   hex characters. Export the patch:
   `git format-patch -1 --stdout > change.patch`
2. **Sign a link for that patch** with the source signer's private key (run by
   whoever holds the key, locally, outside the hook):
   `node tools/link-chain.mjs sign --kind code-transfer --input change.patch --from Acta-Three --ref <64-hex-commit> --key <private.pem> --chain transfers.json --out change.link.json`
   `prevSha256` is taken from the last link in `transfers.json` (or genesis if
   this is the first).
3. **Target side** (say Acta Diurna, SHA-1) verifies **before applying**, using
   only public keys:
   `node tools/link-chain.mjs verify-patch --link change.link.json --patch change.patch --keys trusted-public-keys.json --prev <prev-link.json>`
   This checks that the patch bytes match `contentSha256` exactly, that the
   signature is from a trusted public key, and that `prevSha256` attaches to the
   expected previous link. If a single byte of the patch changed in transit, it
   fails here and is not applied.
4. **Apply in the target's own format** (e.g. `git am change.patch`, with its
   own identity settings). The target's new commit gets a **SHA-1 (40 hex)**
   commit hash — git history stays separate, format stays native on each side.
5. **Close the loop on the chain** by signing the next link from the target
   (its new `ref` is that 40-hex SHA-1 commit, `prevSha256` points at
   `change.link.json`'s digest, `contentSha256` fingerprints the resulting state
   or patch as agreed). A verifier with public keys only can then walk one chain
   whose `ref` values include both 64-hex SHA-256 commits and 40-hex SHA-1
   commits — one visible verifiable chain, two separate git repositories.

*(Dated note, 2026-12-22, from the sixth bridge link: `sign` takes `--ref` as a
free string and `verify-patch` never looks at its shape, so an abbreviated commit
hash chains without complaint. The first signing of link 6 used the short hash
printed by `git commit` — `199f1bd` — and verified green. Take `--ref` from
`git rev-parse HEAD` instead, and if a short ref is already in the chain, restore
the chain to its previous length and sign that link again rather than appending a
correction.)*

## Two chains, one record shape

*(Added 2026-12-22, when the public log surface arrived and used this same format
for a second ledger.)*

- A **chain** is a file of these links; the record shape does not say which chain
  it is. Acta-Three holds two: `docs/bridge-transfers.chain.json` (`kind:
  "code-transfer"`, the patch flow above) and `src/public-logs.chain.json`
  (`kind: "log-entry"`, one link per visitor log offered). `tools/link-chain.mjs`
  signs and verifies either with no change — only `kind`, the content being
  fingerprinted and the `ref` target differ.
- **Acta-Three holds the master for each.** The log chain is copied
  byte-identically into the sibling repositories so all three published sites
  report one head; the transfer chain lives in Acta-Three alone. A copy never
  amends its own ledger — work arrives as a patch, the master's chain gains the
  link, and the updated file is copied back out.
- **The push guard enforces append-only across commits.** A push that adds or
  modifies a `*.link.json` or `*.chain.json` is verified with the public keys in
  `~/.qoder/hooks/chain-trusted-keys.json`, and its earlier links must appear in
  the committed file unchanged and in order. A trusted signature does not lift
  that: a trusted key can add a link, not rewrite ones already pushed. Pushes with
  no chain files are unaffected, and no push marker lifts this check.
- **Withdrawal edits the payloads, never the chain.** A log's text is keyed by its
  link digest in `src/public-logs.payloads.json`, so taking an entry back moves
  that digest from `entries` to `withdrawn` and leaves every link, signature and
  `prevSha256` exactly where it was. The chain then still proves that an entry was
  offered and when, while the viewer shows it as withdrawn.
  `docs/public-logs.md` describes that surface.

## What this does not prove (kept explicit)

- **Chain integrity, order and signer identity only.** It does not prove that
  plaintext is non-sensitive, nor that the person named in `from` typed it —
  only that a trusted signing key signed these bytes after these prior links.
- **Root of trust is the trusted public key list.** If an attacker replaces a
  trusted public key, they can mint chain heads. Keep trusted key lists where
  only Sloth or a trusted maintainer can change them (review diffs to them).
- **Signatures from `signLink` are not OpenPGP signatures.** They are plain
  Ed25519 over canonical JSON so verification needs no GnuPG and works in
  browsers and offline tools without agents or keyrings.
- **The append-only guard sits on this machine, not in the repositories.** It runs
  before a `git push` here, so a change made elsewhere — a GitHub web edit, an
  `gh api` upload, a clone on another computer — does not pass through it. Anyone
  can still verify the chain from the links and the public keys; what differs is
  where the refusal happens.

*(Dated note, 2026-12-22, from the first dogfood bridge: on Windows `core.autocrlf`
can check out CRLF working-tree files where another checkout holds LF. For
confirmation links over a file's state, hash the **committed git blob bytes**
(`git show <commit>:<path>`), not the working-tree checkout — git blobs are
platform-independent, and that is how `L2` and `L4` were signed.)*
