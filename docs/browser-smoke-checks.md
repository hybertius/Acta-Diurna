# Browser smoke checks — the four surfaces

*A repeatable pass to confirm each published surface actually behaves in a real
browser, not only in automated tests. Written 2026-12-20 by Sloth and Qoder.
Tool-agnostic: any browser will do — the address bar, DevTools, Playwright or
Selenium all reach the same checks. Results are logged below and grow downward;
older entries stay as they were.*

## Why this exists

Automated checks and code reading say the logic is sound; they do not say a
page renders, a link lands, or a narrow phone shows the whole header. This list
is the short walk that catches those. It is a smoke pass, not full coverage.

The four surfaces and the routes between them are described in
[reader-routes.md](reader-routes.md). The archive's own build and form notes are
in that repository's `AGENTS.md`.

## How to run

- **Acta Diurna (local).** From the repository root:
  `python -m http.server 8013 --bind 127.0.0.1`, then open
  `http://127.0.0.1:8013/src/`. A background server dies with its session, so
  start a fresh one. Use a port you have not used before, or a private browser
  profile: `localStorage` is per-origin, and a reused port carries the last
  visitor's language and notes. Never run these checks against the published
  site, and never write into a real pile.
- **The other three (live).** `https://hybertius.github.io/lore-cairns/`,
  `…/L.O.R.E-Cairns-Wiki/`, `…/L.O.R.E-Cairns-Gallery/`. Read-only checks:
  arrival, navigation, rendering.

*(Dated note, 2026-12-22 — "Never run these checks against the published site"
above is now **Ask, not Never**. At Sloth's word ("as long as you ask first or
if it's a routine operation"), browser checks against a published site are
allowed when Sloth asks for them or as part of a routine operation, and
otherwise after asking him first. Two things do not change: never write into a
real pile, and on any Acta Diurna-family **published** origin prefer a separate
or private browser profile — or clean up every key written — because
`localStorage` on that origin may hold a real visitor's pile. HTTP checks and
Actions-status checks remain routine and need no asking.)*

## Acta Diurna — interaction

- [ ] Home loads with no console errors apart from a `favicon.ico` 404.
- [ ] Planner: **Keep activity** writes only the activity store, leaves date and
  time untouched, and adds no plan. Re-keep unchanged words is blocked (button
  disabled); changed words keep a second template.
- [ ] **Use** over different words opens the in-place choice; cancel preserves
  the words, confirm replaces them and keeps date/time.
- [ ] **Remove**: cancel writes nothing; confirm removes only that template and
  leaves plans built from it.
- [ ] **Backup**: Download produces a `version: 3` file, restores say nothing
  was uploaded; re-importing over non-empty storage skips matching ids and stops
  a same-id/different-content part without overwriting it.
- [ ] Keyboard only: Tab to each confirmation and Enter it, in English and
  Swedish; the Swedish catalogue matches key-for-key (a test enforces this).
- [ ] Widths 320, 375 and desktop with a long activity name and a multiline
  note: no horizontal overflow from the page.

## Cairns archive

- [ ] The published footer offers refreshments without a reading threshold, and
  its link reaches the gallery deep-link below.

## Cairns gallery

- [ ] A hash link such as `…/#room-stand-at-the-fork` lands on the named room in
  a real browser (the route uses `location.hash` and `scrollIntoView`).

## Cairns wiki

- [ ] Getting-started loads; no `file://` links remain visible to a visitor
  (some generated pages still carry them); the Mermaid diagrams render with the
  text alternative beside them.

## Results log

### 2026-12-20 — Acta Diurna, Playwright (system browser)

All six Acta interaction checks **passed**. Narrow layout found one defect: the
header `.top-navigation` is a single-row flex with no `flex-wrap`, so the five
nav buttons overflow horizontally below about 540px (document scroll width 336
vs client 305 at 320px; 362 vs 360 at 375px). Activity and plan content itself
wraps correctly (`overflow-wrap: anywhere`). Fix left as a visual decision. See
[exploration-2026-12-19.md](exploration-2026-12-19.md) for the full walk.

Archive, gallery and wiki checks were **not** run this pass; the earlier
handover notes say the archive-footer link and the gallery hash landing still
wait on a real-browser check.

### 2026-12-20 (later) — nav overflow fix applied and re-checked

The width check above now **passes**. The fix is one rule in the `max-width:
540px` block of `src/styles/screens.css`: `.top-navigation` gains
`flex-wrap: wrap; justify-content: center;` and its gap becomes `6px 4px`. The
five nav buttons wrap onto two centred rows instead of running off the right
edge. Re-measured in the system browser:

- 320px — document scroll width 305 vs client 305, **0px overflow**, nav on 2 rows.
- 375px — scroll width 360 vs client 360, **0px overflow**, nav on 2 rows.
- 1280px — unchanged: base rule keeps `flex-wrap: nowrap`, single row, 0px overflow.

Before/after screenshots are kept outside the repository, in
`Acta Diurna Older Iterations/Screenshots/Overflow verification/`.

### 2026-12-20 — reader's round trip

Walked the current app in the system browser on two fresh local origins, using
disposable words. No real pile, public submission or production data was used.

- **Read without keeping — pass.** Home opened with empty storage. Find another
  changed the excerpt and kept focus on its button without writing a collection.
- **Keep and write — pass.** The selected Luna excerpt kept its attribution.
  Explicitly checkpointed writing survived reload exactly, then saved to the
  private pile; the matching checkpoint cleared and focus moved to the pile
  heading. Literal `<em>` text remained text, not formatting.
- **Backup and return — pass.** The actual Download backup button produced a
  version 3 file with two stones. Choosing it at the second empty origin wrote
  nothing until Restore stones was pressed. Both records retained their IDs,
  kinds, source references, words and saved dates.
- **Repeat return — pass.** Choosing and restoring the same file again reported
  0 new stones; the two existing records stayed unchanged, without duplicates.
- **Return Home — pass.** Closing the preview and going Home retained both records
  and focused the Home heading.

The downloaded file stayed in the connector's output directory outside the
repository. This walk checked the reader path and stone portability, not plan
editing or every backup part. The only browser console error was favicon.ico 404.

### 2026-12-22 — public logs on the three published sites, Playwright (system browser)

Run at Sloth's ask, read-only, with nothing written into a real pile. It covered
the public logs pages and their entry point from the app home, which is what this
work added; the archive, gallery and wiki checks above were not re-run.

Origins: `https://hybertius.github.io/Acta-Three/`, `…/Acta-Diurnas/` and the
live `…/Acta-Diurna/`.

- **Viewer — pass on all three.** `public-logs.html` fetched its own
  `./public-logs.chain.json`, `./public-logs.payloads.json` and
  `./public-chain-keys.json` and reported `status ok`: "Chain OK — 0 published
  entries yet (genesis chain verified in your browser)", with chain head
  `0000…0000` identically on each site. The Re-verify button took a real click on
  Acta-Three, showed the transient "Verifying chain and payloads locally in your
  browser…", and returned to the same banner and head. No sealed-entry controls
  appear, which is right while the chain is empty — Copy GPG and Download `.asc`
  belong to an entry, so they stay unexercised until the first log entry lands.
- **Compose — pass on all three.** `pgp-sloth-sender` is the preselected encoding,
  both consent boxes start unticked, and `download-packet` and `mailto-btn` are
  disabled. Each consent has its own `label[for]` and no label holds the notice
  link (`label a` count 0); the notice link sits in its own paragraph ahead of the
  boxes. The review mailbox line reads `lorecairns@proton.me`, and the
  manual-encode line names the sender fingerprint plus `<your-own-key-id>`.
- **Draft scoping — pass, and worth the check.** All three sites share one origin,
  and a browser namespaces `localStorage` by origin rather than by path, so these
  sites can collide by design. Typing a nickname on Acta-Three wrote exactly
  `acta-three.public-log-draft.v1`; on Acta-Diurnas it wrote exactly
  `acta-diurnas.public-log-draft.v1`. The draft is per site, not shared. Clear
  draft emptied the fields and removed its key. Nothing was typed on the live app;
  its compose page was read as loaded.
- **Notice — pass on all three.** `v1.1`, five numbered sections including "3.
  What the toggles mean", zero `PLACEHOLDER-LEGAL-TEXT`, no IMY mention, the
  retention sentence with its two-month ceiling, and the verbatim line "If your
  stone gets published — a copy is at hand." Rendered body text measured 4228
  characters on each site.
- **Home entry point — pass on all three.** The nav row after `</main>` offers
  both logs links with relative `href`s and reaches the viewer, and the app booted
  with three children in `#app` on each. Acta-Three's title stays
  `Acta-Three — A place to land`; the copy and the live app both read
  `Acta Diurna — A place to land`, unchanged by this work.
- **Storage hygiene.** The profile already held one unrelated key
  (`vitepress-theme-appearance`) before the first navigation, and no `acta-*` key
  existed at any point. Each key this pass wrote was removed by the page's own
  Clear draft, so the pool ends where it started.
- **Console.** One error across the whole session: the known `favicon.ico` 404 at
  `https://hybertius.github.io/favicon.ico`. No page errors, and no failed fetch
  of chain, payloads or keys on any site.

Not covered here: the Swedish strings and a keyboard-only walk of these pages —
switching language writes a locale key on a published origin, so that stays a
local run — the sealed-entry controls, and any real submission.
