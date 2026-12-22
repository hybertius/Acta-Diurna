# Acta Diurna

A quiet place in the day, and a front door to the L.O.R.E. Cairns. Land on a
short excerpt from the archive, fetch another, keep it privately, or write a
stone of your own. Planning, Paths onward, and a Campfire sit alongside it.
English is the default interface, with Swedish one click away. The forest-and-paper
palette stays; source excerpts and personal words are never rewritten or translated.

It is one of four public surfaces — this app, the Cairns archive, its wiki, and the
gallery — and a static, build-free site: plain HTML, CSS and ES modules, with no
framework, no dependencies and no server. Everything a visitor keeps stays in that
browser's `localStorage`; nothing is sent anywhere.

*Current state verified against the code on 2026-12-21.*

*(Dated 2026-12-22: the public log surface arrived after that date, so the paths
listed below are the private app screens and the log pages are described in
[docs/public-logs.md](docs/public-logs.md) and in `AGENTS.md`. The "four public
surfaces" line above still counts the destinations a visitor is routed between;
[Acta-Diurnas](https://github.com/hybertius/Acta-Diurnas) and
[Acta-Three](https://github.com/hybertius/Acta-Three) are published siblings of this
app under their own storage prefixes — variants, not new surfaces.)*

## The five paths

- **Home / Dagen** — a small landing: three attributed Cairns excerpts, manual
  browsing (**Find another**), and **Keep in my pile** to save one privately. A
  local selection, not a live connection to the archive.
- **My pile / Min hög** — your saved excerpts and personal notes. A kept excerpt
  holds the words it was kept with, and says so quietly when the archive page has
  since been reworded or has gone from the archive; the copy in your pile never
  changes under you. Deletion asks in place. Two ways out: **Download a text copy**
  for reading, and **Backup and return** for a restorable file (below).
- **Planning / Planera** — your own title, date, optional time and notes; a week
  view and upcoming/earlier lists. **Saved activities** are reusable templates:
  **Keep** stores name and notes only, **Use** fills the form without touching the
  date/time, **Remove** never edits plans already made from it. Plans are
  independent copies, not live links.
- **Paths / Stigarna** — onward links to the archive, the wiki guide and the
  gallery, plus a note on a possible future shared "mountain" that is not connected
  here.
- **Campfire / Bålet** — a meeting place with no same-hour required. Leave a log in
  answer to three open questions; each log hangs for a set number of days, then
  cools and clears from this browser. Nothing is sent and no author is recorded.

There is no account, publishing flow, notification service or live feed. Keeping a
stone never submits it anywhere.

*(Dated 2026-12-22: one exception now stands beside those screens. A visitor may
offer a **public log entry** — composed locally, consented to twice, sent to the
keeper's review mailbox, and published only if the keeper accepts. There is still no
account, no notification service and no live feed, and keeping a stone still submits
nothing. The log pages are separate screens reached from links under the app, and
[docs/public-logs.md](docs/public-logs.md) describes them.)*

## Temporally adjacent, not a daily obligation

Acta Diurna is not a daily obligation. Landings have no designed expiry tied to the
day, and returning does not create a backlog. There are no participation rewards,
streaks or contribution-based standing — the journey is its own reward. Planning is
an optional neighbour to the encounter, not its measure. Day-oriented labels do not
establish a required cadence; the reasoning is in
[Acta Diurna — a front for the Cairns](<docs/Acta Diurna - Cairns front.md>).

## Everything stays in your browser

Each collection lives under its own `localStorage` key: `acta-diurna.stones.v1`,
`.plans.v1`, `.activities.v1`, `.draft.v1`, `.fire.v1`, `.locale.v1`. Clearing
browser data removes them. Uncheckpointed writing survives navigation and language
changes inside the open app, but not a reload — **Save plan** and **Keep draft for
later** are the explicit keeping actions. A kept draft checkpoint restores when you
reopen the app; saving a stone clears its unchanged checkpoint, and a newer
checkpoint from another tab is left alone.

*(Dated 2026-12-22: one further key exists, and it is not part of the pile —
`acta-diurna.public-log-draft.v1`, written only while composing a public log entry,
named per site so the published siblings never share a draft. Opening the mail app
does not clear it; **Clear draft** does. The log viewer writes nothing at all.)*

Keeping a stone writes its text once. Later visits compare that copy with whatever
the landing says now, which is why a reworded page shows as a note rather than
silently rewriting what you saved. If a landing has gone from the archive
altogether, that one stone carries a note saying so — the page is no longer there,
the stone keeps its words — while the rest of the pile, saving and backups carry
on.

## Backup and return

In **My pile** (and from Planning), **Download backup** writes a versioned UTF-8
JSON file — `acta-diurna-backup`, version 3 — holding your stones (with original
IDs, dates and source references), the kept draft checkpoint, saved plans and saved
activities. Unfinished forms, preferences, interface language and fire logs are not
included.

**Choose a backup** to preview it, then restore **stones**, **checkpoint**, **plans**
and **activities** separately, each under its own storage lock. Matching IDs are
skipped when their contents match; different words under the same ID stop that part
without overwriting what is here. A different existing checkpoint is never replaced,
and unfinished words in the current tab stay intact. Invalid files or unreadable
storage are left untouched.

The download is a plain file, so it carries between browsers and into a fresh
session — the browser's own storage does not, but the file does. Earlier files still
import: a version 1 writing-only backup restores stones and the checkpoint and leaves
plans and activities unchanged; a version 2 general backup does the same for
activities. Files are unencrypted and should be kept private; nothing is uploaded,
and hashing is left to your own tools and choice.

## Interface language

Choose **English** or **Svenska** in the shared header. English is the default; the
choice is saved in `acta-diurna.locale.v1`. Other open tabs keep their language until
you change it there or reload. Changing language preserves the route, valid choices,
draft and stored collections. Excerpts, titles, authors, source links and personal
words are never translated. Export headings follow the locale; the exported words and
attribution stay original, with ISO saved timestamps. Dates use `en-GB` or `sv-SE`,
times stay 24-hour, and weeks start Monday. Interface copy lives in
`src/scripts/locale.js`; the English and Swedish catalogues share keys, and a test
enforces it. Simplified Chinese remains a future pass, not an available locale yet.

## Run locally

From the repository root: `python -m http.server 8000`, then open
`http://localhost:8000/src/`. Plain HTML, CSS and JavaScript — no build step. A
background server dies with its session, so start a fresh one, and use a port you
have not used before (or a private browser profile) so one visitor's `localStorage`
does not leak into the next. Available times and activities are sample data.

## Prepare a shareable static package

`node tools/prepare-static.mjs` writes `dist/` with a root `index.html`, the modules,
styles and an explicit list of the app's images; only application files and an empty
`.nojekyll` marker are included — no docs, debriefs, local tooling, credentials or
browser writing. The destination must not already exist, so a prepare cannot
overwrite a folder or carry stale files in; for another build, pass a fresh path
under the ignored `build/`, for example
`node tools/prepare-static.mjs build/static-next`. Preview with
`python -m http.server 8770 --bind 127.0.0.1 --directory dist`. A changed host or
port is a different storage origin — bring existing writing over deliberately through
a backup rather than expecting it to appear.

## Publishing

Pushing does not deploy. `.github/workflows/publish-static.yml` runs only when
started by hand through **Run workflow** on `master`, and Sloth starts it. It checks
the tests, prepares the app-only package and uploads only `dist/`; it does not run on
pushes or pull requests. Only the files listed in `tools/prepare-static.mjs` are
published — `docs/`, `tests/` and `AGENTS.md` stay in the repository.

*(Dated 2026-12-22: the file list is 29 entries, 30 with the empty `.nojekyll`
marker, after the public log pages, scripts and data files joined it. The run checks
three things before packaging: the reliability suite, the public-logs suite, and
`node tools/verify-public-chain.mjs --release`, which refuses a placeholder mailbox,
an unset GPG key, a draft notice version or a notice still holding placeholder legal
text.)*

[Acta-Diurnas](https://github.com/hybertius/Acta-Diurnas) is a free-running copy of
this app, published at its own address. It writes to a separate set of
`localStorage` keys, so the two piles never meet, and it keeps this repository as its
upstream remote, so work there cannot reach the site you are reading. Backup files
carry between the two unchanged.

*(Dated 2026-12-22: a second sibling,
[Acta-Three](https://github.com/hybertius/Acta-Three), is a SHA-256 repository
published at <https://hybertius.github.io/Acta-Three/> under the `acta-three.`
prefix. Git cannot carry commits between different object formats, so work moves as
patches with signed chain links, and the master public log chain is held there. All
three remain one app in three places, not three piles in one browser: a browser
namespaces storage by origin, and GitHub Pages serves all three from the same one, so
the prefixes are what keep them apart.)*

## Reliability checks

Three suites, all `node --test` on Node 24 with no dependency install, running the
application logic in isolated browser-like contexts that share storage and a lock
queue.

*(Dated 2026-12-22: five suites now. `node --test tests/linkChain.test.mjs` covers the
signed link format — that a verifier trusts only the public keys it is given, and that
a rewritten earlier link breaks the chain rather than quietly passing.
`node --test tests/publicLogs.test.mjs` covers what a public log bundle must satisfy
and what the release gate refuses. Both run the same way, with no install step.)*

`node --test tests/reliability.test.mjs` covers storage and backup round-trips,
locale catalogue parity, draft and selection preservation, and the publish guard —
87 cases as of 2026-12-20, run the command for the live count. Private writes happen
under same-origin Web Locks; if locking is unavailable, saves stop with a warning
rather than risk overwriting another tab.

`node --test tests/stoneDrift.test.mjs` covers the kept-stone comparison: agreement
shows nothing, drift shows the older words beside the note in both interface
languages, a stone you wrote yourself is never marked, and an export and restore
round trip keeps the note without a format change — 6 cases.

`node --test tests/goneSource.test.mjs` covers a kept stone whose source page is
gone: the stone keeps its words and says the page is no longer in the archive in
both interface languages, is not drawn as drift, survives an export and restore,
and keeping and saving still work beside it — 7 cases.

A standing cross-surface browser pass lives in
[docs/browser-smoke-checks.md](docs/browser-smoke-checks.md) — run it against a local
server, never the published site.

*(Dated note, 2026-12-22: "never the published site" became **Ask** at Sloth's
word — browser checks on a published site are welcome when he asks or in a
routine operation, and after asking first otherwise. Still never into a real
pile.)*

## Project structure

- `src/` — markup, styles and ES-module scripts
- `assets/` — images, icons and other static assets
- `tools/` — local-only build helpers (not published)
- `tests/` — the Node suites: reliability, stone drift and gone source
  *(dated 2026-12-22: and link chain and public logs — five suites)*
- `docs/` — product and design decisions, dated snapshots and retired documents
- `Older Builds/` — runnable preserved snapshots, each with its own notes, plus
  `Older Docs/` for guides the current app retired

## Where the reasoning lives

- [Acta Diurna — a front for the Cairns](<docs/Acta Diurna - Cairns front.md>) —
  this iteration's intent, implemented behaviour and localisation direction.
- Dated snapshots: [2026-12-16](docs/state-2026-12-16.md) and
  [2026-12-17](docs/state-2026-12-17.md), kept beside the earlier notes.
- [exploration-2026-12-19.md](docs/exploration-2026-12-19.md) — decisions through the
  planner and backup work.
- [reader-routes.md](docs/reader-routes.md) — why the routes between the four
  surfaces are shaped the way they are.
- [public-logs.md](docs/public-logs.md) — how the public log surface works: the
  consent gate, what a browser re-verifies on its own, withdrawal by payload, and
  what the chain deliberately does not prove.
- [campfire-draft.md](docs/campfire-draft.md) and
  [user-feedback.md](docs/user-feedback.md).
- **Retired READMEs** live in `docs/Readme Iterations/`, the most recent being
  [README-2026-12-21.md](<docs/Readme Iterations/README-2026-12-21.md>). This README
  supersedes it; the archive is kept as a record of how the reasoning evolved —
  something to see, not something to measure value against.
- **Superseded guides** from the training planner live in
  `Older Builds/Older Docs/`, where
  [that folder's notes](<Older Builds/Older Docs/README.md>) say what each file
  recorded and which current document replaces it.

Milestone 1 intentionally excludes reminders, real calendar integration, accounts,
analytics and machine-learning recommendations.
