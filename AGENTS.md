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

## Names and commits

- Public content names Sloth, Bird and Qoder. Real names and email addresses
  stay out of file contents and commit messages; the sites' own addresses are
  the exception.
- Commits made together end with "Built together by Sloth and Qoder."
