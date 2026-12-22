# Acta Diurna — notes for agents

Plain facts about this repository, written 2026-12-17 by Sloth and Qoder. They
describe how things are here; they are not orders.

## What this is

- A static, build-free web app: HTML, CSS and ES modules in `src/`, with no
  dependencies and no server. The default branch is `master`.
- One of four public surfaces: the L.O.R.E. Cairns archive, its wiki, the
  gallery, and this app.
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

## Publishing

- Pushing does not deploy. `.github/workflows/publish-static.yml` runs only
  when started by hand on `master`, and Sloth starts it.
- Only the files listed in `tools/prepare-static.mjs` are published; `docs/`,
  `tests/` and this file stay in the repository.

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
