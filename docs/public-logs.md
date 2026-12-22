# The public log surface

Plain facts about the public log pages, written 2026-12-22 by Sloth and Qoder.
They describe how things are here; they are not orders.

## What it is for

A visitor can offer words for public posting without an account, without a
server, and without anything leaving the browser until the visitor itself opens
a mail app or saves a file. The visitor composes, chooses how readable the body
should be, consents twice on purpose, and sends the result to the keeper's
review mailbox. The keeper decides what becomes public. Whatever is published
sits in a signed chain that any browser can re-verify, so a visitor never has to
trust the page that shows them the entries.

It is the same shape as the Cairns stone form — local composing, explicit
consent, human review — with a verifiable public record underneath it.

## The three pages

- `src/public-logs.html` — the viewer. It fetches the chain, the payload
  document and the public keys from its own folder, verifies every link and
  every payload digest locally, and prints the chain head it computed. It never
  decrypts, and it never reads or writes `localStorage`.
- `src/public-log-compose.html` — the composer. Canonical preview first, then
  two consent boxes, then the ways out. The encoding choice preselects the
  multi-recipient option: sealed to the keeper's key *and* to the writer's own
  key, so a copy stays readable to the person who wrote it.
- `src/public-logs-notice.html` — the notice a visitor reads before consenting.
  Its version is a configuration value, not prose in a page.

The app home offers both pages in a `nav[aria-label="Public logs"]` row placed
after `</main>`. Its links are relative (`href="public-logs.html"`) because
`tests/reliability.test.mjs` matches `href` values against the exact packaged
filenames.

## The four data files

- `src/public-logs.chain.json` — the chain: a **pure array of bare link
  objects**, schema `acta-chain-link/1`, `kind: "log-entry"`. Never
  `{ link, body }` wrappers; `verifyChain` rejects them.
- `src/public-logs.payloads.json` — `{ "entries": {}, "withdrawn": [] }`.
  `entries` maps a link digest to the exact signed payload text; `withdrawn`
  holds digests whose text is gone.
- `src/public-chain-keys.json` — public Ed25519 verification keys by label
  (`"Sloth"`, `"Qoder (agent)"`). No private key ever appears in a repository.
- `src/public-logs-config.json` — the review mailbox, `noticeVersion`, the
  keeper's GPG public key and key ID, and the consent labels the composer
  renders. Changing a consent label changes what a visitor agreed to, so it is a
  notice-version decision, not a string tidy-up.

## What the browser proves, in order

`verifyPublicLogBundle(chain, payloadsDoc, trustedKeys)` is async and positional.
It fails, with a stage name, when:

- the chain is not an array, or a payload document is not
  `{ entries: {}, withdrawn: [] }`;
- any link is missing, bad, or signed by a key absent from the trusted list, or
  the chain does not link from genesis;
- a link is not `kind: "log-entry"`;
- a payload or a withdrawn digest has no matching link, or a digest appears
  twice in `withdrawn`;
- a withdrawn entry still holds text;
- a live entry has no payload, its text hashes to something other than the
  signed `contentSha256`, is not valid JSON, or is not canonical — which also
  proves no field beyond `encoding`, `label` and `body` was added after signing.

It returns `head`, `count`, `activeCount`, `withdrawnCount` and the ordered
items, so the page states what it checked rather than asking to be believed.

## Withdrawal

Withdrawal edits `public-logs.payloads.json` only: the digest moves from
`entries` to `withdrawn`, and the text is deleted. The chain file is never
rewritten — an earlier link cannot be removed or edited without breaking every
link after it, which is the point of the chain. A withdrawn entry stays visible
as withdrawn, and no page can show its words again.

Sealed entries keep their words in the payload even while on display, because
GPG armour is not deterministic: ciphertext cannot be matched against a
withdrawn digest, so the digest is the only handle. That is why withdrawal works
on the payload map rather than by searching text.

## Keys, and what stays local

- The viewer writes nothing at all.
- The composer autosaves to one key per site,
  `` `${segment.toLowerCase()}.public-log-draft.v1` `` —
  `acta-three.`, `acta-diurnas.` or `acta-diurna.` to match the app's own prefix.
  GitHub Pages serves every project site from one origin and browsers namespace
  `localStorage` by origin, not path, so the per-site name is what keeps three
  copies from sharing one draft.
- The draft is **not** cleared by opening the mail app: an unsent draft is
  better than a lost one, and nothing proves a message was sent. **Clear draft**
  is the only action that removes it.
- A submission packet separates `publicFields` — the write-list payload, the
  only part that can ever be published — from `privateEnvelope`, which carries
  `noticeVersion`, the live notice's SHA-256, the consent labels actually
  ticked, and `exportedAt`. The envelope is correspondence for the review
  mailbox and never enters repository JSON.
- `mailto:` is offered only for short plaintext (1800 characters or fewer).
  GPG armour is never put in a URL, where clients mangle it.
- Nothing on this surface touches the visitor's pile keys.

## The keeper's release gate

`node tools/verify-public-chain.mjs --release` verifies the chain and refuses to
call a bundle releasable while the mailbox is missing or placeholder-shaped, the
GPG key or key ID is unset, `noticeVersion` still starts with `v0`, or the notice
still contains `PLACEHOLDER-LEGAL-TEXT`. The publish workflow runs it in the
`prepare` job alongside `reliability` and `publicLogs`, before packaging.

`prepare-static.mjs` lists the three pages, the three scripts, `link-chain.js`
and the four JSON files, so the packaged site is 30 files with `.nojekyll`.
`docs/`, `tests/` and `AGENTS.md` stay in the repository.

## One chain, three sites

The master log chain is `src/public-logs.chain.json` in **Acta-Three**. The
siblings carry it byte-identically, copied from blobs rather than working trees,
so all three sites report the same head and the same notice hash. A transfer
between repositories is recorded as a `code-transfer` link in Acta-Three's
`docs/bridge-transfers.chain.json` — a separate ledger from the log chain, and
append-only in both cases.

## What this does not prove

- It does not prove who wrote an entry. A link shows that a key holder signed a
  digest at a chain position; identity stays a keeper judgement.
- It does not prove the words were never elsewhere. It proves that what is
  displayed matches what was signed, and that nothing was added after signing.
- It does not encrypt anything in the repository. Sealed bodies are already
  ciphertext when they arrive; the page that shows them cannot open them.
- Chain order is not a clock. A timestamp in a link is a claim by its signer, so
  ordering is by position.

## State of it today

The chain is empty: head `0000…0000`, `entries` and `withdrawn` both empty, and
the notice at `v1.1`. The sealed-entry controls — copy the armour, download
`.asc` — belong to an entry, so they stay unexercised until the first published
log lands. `tests/publicLogs.test.mjs` covers the bundle rules and the release
gate; `node --test tests/publicLogs.test.mjs` runs it with no install step.
