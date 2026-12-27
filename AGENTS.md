# Acta Diurna — notes for agents

Plain facts about this repository, written 2026-12-17 by Sloth and Qoder. They
describe how things are here; they are not orders.

## What this is

- A static, build-free web app: HTML, CSS and ES modules in `src/`, with no
  dependencies and no server. The default branch is `master`.
- One of four public surfaces: the L.O.R.E. Cairns archive, its wiki, the
  gallery, and this app.
  - *(Dated 2026-12-22: that count still means the destinations a visitor is
    routed between. `Acta-Diurnas` and `Acta-Three` are published siblings of this
    app, each with its own storage prefix — variants, not new surfaces. Sloth's
    call.)*
- Everything a visitor keeps stays in that browser's `localStorage`; nothing is
  sent anywhere.

## Running and checking

- Tests: `node --test tests/reliability.test.mjs` (Node 24, no install step).
- Local preview: `python -m http.server 8000` from the repository root, then
  `http://localhost:8000/src/`.
- Interface strings live in `src/scripts/locale.js`. The English and Swedish
  catalogues have the same keys, and a test checks that they match.
- A browser smoke pass across the four surfaces is kept in
  `docs/browser-smoke-checks.md`. Run it against a local server on a fresh port,
  or a private browser profile, so one walk's `localStorage` does not leak into
  the next; never run these checks against the published site.
  - *(Dated note, 2026-12-22 — the "never" above is now **Ask, not Never**, at
    Sloth's word: browser checks on a published site are allowed when Sloth
    asks for them or as part of a routine operation, and otherwise after
    asking first. Never write into a real pile; on a published app origin use a
    separate/private profile or clean up what you write.)*
- A Playwright connector can drive those checks in a real browser. On this
  machine it launches the installed system browser, not a separately bundled
  Chromium, so the first run needs no extra download. If its tools are missing
  from a session, that is the connector not being attached to this one, not a
  broken install: a new session attaches it again.
- Three suites: `tests/reliability.test.mjs`, `tests/stoneDrift.test.mjs` and
  `tests/goneSource.test.mjs`. The drift and gone-source suites compose locale,
  domain, weekly-summary and app into one fake browser tab, so the notes are read
  from a rendered pile rather than a helper.
  - *(Dated 2026-12-22: **five** suites now. `tests/linkChain.test.mjs` and
    `tests/publicLogs.test.mjs` joined them; counts that day were `publicLogs` 9,
    `linkChain` 8, `reliability` 87, `stoneDrift` 6, `goneSource` 7. Run the
    commands for the live count.)*
- A kept stone whose source page is gone no longer blanks the pile: the stone
  keeps its words and shows `pile.gone` in its own note (`src/scripts/app.js:1045`)
  in both languages, while the rest of the pile, saving and backups carry on. Only
  a stone whose stored shape is broken still stops the read. Built in the copy and
  ported here on 2026-12-21, attribution guard first (`:1043`); the validator at
  `:665` now checks the stone's shape, not whether its landing still exists.
- Two locale guards, neither covering a key missing from both catalogues: the parity
  test (`tests/reliability.test.mjs:542`) compares the en and sv key sets, and the
  render test (`:192`) scans only for `planner|plan|plans|backup|week|notice|warning`
  leftovers. `translate` throws on a missing key, so the both-catalogue case fails
  loudly at a drifted stone — which `tests/stoneDrift.test.mjs` renders in both
  languages.
- What those two guards do not do: parity establishes agreement between the
  catalogues, and the render test establishes coverage of the paths it walks and the
  keys it names. Neither shows that every string a screen could reach exists in
  both, so a key added to `src/scripts/locale.js` that no test renders is checked for
  agreement only. The distinction was drawn by Captain C. while reviewing the note
  above.
- A free-running copy lives at `https://github.com/hybertius/Acta-Diurnas`, with
  its own `acta-diurnas.` storage prefix and its own publish run. The drift note
  was built there first and ported here as `8e92859` on 2026-12-21; the
  attribution guard and the gone-source degradation came over from the copy the
  same day.
  - *(Dated 2026-12-22: a second sibling exists,
    `https://github.com/hybertius/Acta-Three`, a SHA-256 repository published at
    `https://hybertius.github.io/Acta-Three/` under the `acta-three.` prefix.
    Nothing crosses between it and this repository by git — different object
    formats — so work moves as patches with signed chain links.)*

## The public log surface

*(Added 2026-12-22. `docs/public-logs.md` is the mechanism document; this is the
short version of what changed here.)*

- Three pages joined the app: `src/public-logs.html` (read-only viewer),
  `src/public-log-compose.html` (composer with the consent gate) and
  `src/public-logs-notice.html` (the notice, at `v1.1`). A `nav` row after
  `</main>` in `src/index.html` offers both links, with relative `href`s because
  `tests/reliability.test.mjs` matches them against packaged filenames.
  - *(Dated 2026-12-25, later: that `nav` row now sits inside a static
    `<footer class="page-footer site-footer">` after `</main>`, above the closing
    line, and `renderFooter()` is gone from `src/scripts/app.js`. The closing line
    is static HTML carrying `id="site-closing-line"`, which `render()` rewrites
    from `app.footer`. Through `document.getElementById` deliberately, not
    `querySelector`: the reliability harness's `querySelector` falls through to the
    status element for any selector it does not recognise, so a footer lookup that
    way would overwrite every `tab.status.textContent` assertion on each render.
    The two `href`s are unchanged — still relative, still matched against packaged
    filenames. A visitor's phone walk prompted the move: at 390 px the body's row
    flex gave the pile about 248 px while the right side sat empty, so `body` is a
    column now and `.app` fills it with `flex: 1 0 auto` in place of its own
    `min-height: 100vh`. The empty pile's one button reads `pile.readExcerpt`
    rather than `back.home`, which stays where someone really is going back. The
    harness grew by three lines, so the render test and parity test references
    above now sit at `:193` and `:544`.)*
- Four data files came with them: `src/public-logs.chain.json` (a pure array of
  bare `log-entry` links), `src/public-logs.payloads.json`,
  `src/public-chain-keys.json` and `src/public-logs-config.json`.
- This repository carries a **copy** of the master log chain held by Acta-Three,
  byte-identical from blob output, so the three published sites report one chain
  head. Edits to a chain belong to the master; a sibling never amends its own.
- The surface touches no pile key. The composer autosaves to
  `acta-diurna.public-log-draft.v1` only, and opening the mail app does not clear
  it — `Clear draft` is the only removal. The viewer writes nothing at all.
- `src/scripts/app.js`, `locale.js`, `domain.js`, `weekly-summary.js` and
  `src/styles/` are unchanged by this work, which is why visitors' screens stayed
  as they were. Published by the manual run `51103716296` on `199f1bd`.

*(Dated 2026-12-25: a **Harbour** repository exists beside these surfaces, at
<https://github.com/hybertius/L.O.R.E-Harbour> — private, Pages disabled, documents
only, nothing built or pushed. Its `docs/harbour-ticket.md` is a working document,
not a spec, and it changes no line of this app. Two of its conclusions concern this
repository: an arrival is **one entry stamp with no exit record**, because the door
receives nothing — no visitor text, file or key, and no visitor key ever approaches
a trust map — and a stamp is **a point on a visitor's own journey**, not an
attribute of a harbour, so nothing here becomes a timeline or a measure of anyone.
Acta's own logic was the source for that shape and is quoted here with file-and-line
references rather than restated: `app.js:486`–`:497` is why a port that holds
nothing keeps a visitor free to bring earlier writing back, and `link-chain.js:11`
is why a harbour `kind` is a deliberate extension of the grammar rather than a free
value. This repository is SHA-1, so anything arriving from the Harbour travels as
patch content copied from blob output, never as a ref. Sloth's sentence for the
surface, which no code carries: "This is not a replacement model or philosophy. It's
an invitation to inspect oneself and share.")*

*(Dated 2026-12-25, later the same day: the note above is superseded on three of its
four facts. The Harbour is **public and pushed** — branch `main`, three commits, level
with `origin`. GitHub Pages is still disabled. And it is no longer documents only. What
still holds: an arrival is one entry stamp with no exit record, and a stamp is a point
on a visitor's own journey.

- **The door is built.** `mcp/door.mjs` is a hand-rolled stdio JSON-RPC server written
  against MCP revision **2026-07-28**, serving `server/discover`, `tools/list` and
  `tools/call`, and refusing a legacy `initialize` with `-32601`. One tool,
  `take-ticket`, empty input schema. It is registered on this machine in
  `~/.qoder/settings.json` and appears in a session as the `harbour-door` server.
- **The door does no crypto.** It reads a pre-signed stack and six ticket files at
  startup and hands out copies from an in-memory counter; restarts re-hand copies, on
  purpose. An empty stack answers "Leaving with nothing is a complete visit", not an
  error. It also hands an arriving visitor a `resource_link` to
  <https://hybertius.github.io/Acta-Diurna/> — this app is the harbour's landing.
- **Nothing taken today verifies anywhere else.** `scratch/` is gitignored: the stack
  and its public key are local only, minted by `tools/pre-sign-stack.mjs` on an
  ephemeral in-memory Ed25519 key whose private half is never written. No visitor key
  approaches a trust map.
- **This repository's grammar is unchanged.** `src/scripts/link-chain.js:11` still
  holds `code-transfer` and `log-entry`. The spike used a fifth, spike-local copy
  (`tools/harbour-grammar.mjs`) with `entry-ticket` added, and measured that the
  canonical grammar refuses to sign that kind and the machine push guard rejects it
  with "invalid kind".
  - *(Dated note, 2026-12-27 — the M1 act landed: `entry-ticket` is in `KINDS` at
    `src/scripts/link-chain.js:11` now, moved as one coordinated act with the
    other two Acta copies and the on-disk hook file
    (`~/.qoder/hooks/link-chain-verify.mjs:7`). The sentence above stands as the
    record of the hour it described. All five suites green (117/117), and an
    end-to-end loop signed an `entry-ticket` link in this grammar and verified it
    through the live hook (5/5). Landed local and unpushed — pushing this copy,
    the others, and any stamped chain stay separately gated, Sloth's word each.)*
- **The M1 gate reaches in here.** Before any stamped chain is published, four one-line
  commits move as one act — `src/scripts/link-chain.js:11` in each of the three Acta
  repositories plus `~/.qoder/hooks/link-chain-verify.mjs:7` — because **no marker
  lifts chain verification**. Until then an `entry-ticket` inside a `*.chain.json` is a
  guard failure, not a feature. The 2026-12-25 visitor pass did not touch it.
- Open at M0, as properties rather than chores: the signing key, and the chain home —
  the Harbour repository, or `Acta-Three` beside the master log chain. Five documents
  now sit under the Harbour's `docs/`: `harbour-ticket.md`, `mcp-entrance.md`,
  `entrance-milestones.md`, `observations-template.md` and `index.md`. Read them there;
  they are not restated here.
- The port order the Harbour document records: built in `Acta Diurnas`, carried to live
  `Acta Diurna`, then to `Acta-Three` as patch content. This repository is SHA-1, so
  harbour content still arrives as patch bytes copied from blob output, never as a
  ref.
- The Harbour's `harbour-ticket.md` §14 queues README changes in these repositories
  and defers them with its code. The 2026-12-26 retire-and-re-base of all three
  READMEs did not apply them, and no visitor-facing harbour text was added — Sloth's
  call for this pass. One queued item is worth naming because a reader would notice
  it: the pile's "two ways out" stays two, since the third way is not defined
  anywhere yet.)*

## Publishing

- Pushing does not deploy. `.github/workflows/publish-static.yml` runs only
  when started by hand on `master`, and Sloth starts it.
- Only the files listed in `tools/prepare-static.mjs` are published; `docs/`,
  `tests/` and this file stay in the repository.
  - *(Dated 2026-12-22: that list is 29 files, 30 with `.nojekyll`, after the
    public log pages, scripts and data files were added. The `prepare` job now
    runs `reliability`, `publicLogs` and
    `node tools/verify-public-chain.mjs --release` before packaging — the last one
    refuses a placeholder mailbox, GPG key, draft `noticeVersion` or a notice still
    carrying `PLACEHOLDER-LEGAL-TEXT`.)*

## How the docs are kept

- Older docs keep their original sentences. When something changes, a dated
  note goes beside the stale line, so the reason for a decision stays next to
  the decision.
- `docs/state-YYYY-MM-DD.md` files are dated snapshots of what was true that
  day.
- `docs/reader-routes.md` records why the routes between the four surfaces are
  shaped the way they are.
- A front-door document (the README) is different from a dated log: its job is
  "what is this now". When it goes stale, retire the whole file with dignity
  rather than layering dated updates on top — move it into a dated archive, add a
  "superseded by" header, and re-base a clean current one that cross-links back.
  Dated logs (`exploration-`, `state-`) still grow in place instead.
  Example command: `git mv README.md "docs/Readme Iterations/README-YYYY-MM-DD.md"`

## Names and commits

- Real names, email addresses and other sensitive information stay out of file
  contents, commit messages and published content. Chosen public handles are
  attribution, not exposure — a handle marks who is speaking, not a secret kept.
  Checkable rule: if names or addresses appear which are not covered by existing
  agreements, treat them as sensitive, then ask to clarify. If uncertainty arises
  regarding the information being handled, treat it as sensitive until
  clarification has been requested and has arrived.
- When collaborating, include all contributors in the commit message in any order:
  "By (contributor X) and (contributor Y)", extending beyond two in the same
  manner. Shortened from e.g. "Built together by Sloth and Qoder" — an intentional
  change: same meaning, less writing, and the brevity is an outcome. Previous
  commits remain the same.
