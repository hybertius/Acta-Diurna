# Acta Diurna

A local prototype for a quiet place in the day: encounter a small Cairns
excerpt, fetch another, keep it privately, or write a stone of your own.
The training planner remains a separate path, alongside links to the archive
and its guide. Swedish navigation and the existing forest-and-paper palette
carry the prototype; source excerpts remain in their original language.

## Temporally adjacent, not daily

Acta Diurna is not a daily obligation. Landings have no designed expiry tied
to the day, and returning does not create a backlog to complete. There are no
participation rewards, streaks or contribution-based standing: the journey is
its own reward. Planning remains an optional neighbour to the encounter, not
its measure.

The current day-oriented labels do not establish a required cadence. See the
[documented clarification](<docs/Acta Diurna - Cairns front.md#temporally-adjacent-not-a-daily-obligation>)
for the distinction and its design consequences; browser-storage limitations
still apply.

## What works

- **Dagen:** three attributed, bundled excerpts; manual browsing and private saving.
- **Min hög:** saved excerpts and personal notes, deletion with an in-page
  confirmation, and a plain-text export that keeps source attribution.
- **Planera:** the existing sample activity flow, with back navigation and
  selection preservation. Existing saved bookings and preferences are retained.
- **Stigarna:** links to the original Cairns archive and wiki, with an explicit
  distinction between those places and a possible future shared mountain.

There is no connected public mountain, publishing flow, account, notification
service, or live content feed. Keeping a stone never submits it anywhere.

## Project structure

- `docs/` — product and design decisions
- `src/` — static application markup, styles, and scripts
- `assets/` — images, icons, and other static assets

## Run locally

From the repository root, run `python -m http.server 8000` and open
`http://localhost:8000/src/` in a browser. The project uses plain HTML, CSS,
and JavaScript and does not require a build step. Bookings, preferences and
private stones are saved in separate keys in that browser's `localStorage`.
Clearing browser data removes them; the private pile offers a text export.
An unsaved draft survives navigation within the open app, not a page reload.
Available times and activities are sample data. Local storage is not a promise
that the application itself can be reloaded offline.

## Reliability checks

Run `node --test tests/reliability.test.mjs` with Node.js 24. No dependency
installation is needed. The tests execute the application logic in isolated
browser-like contexts sharing storage and a lock queue; actual browser checks
are still needed for rendering, keyboard focus and native cross-tab events.

Private stones and bookings are updated under same-origin Web Locks, using the
existing storage keys and formats. Use a browser with Web Locks on HTTPS or
localhost; if locking is unavailable, saves stop with a warning rather than
risk overwriting another tab. Reload older open tabs after updating the app so
all writers use this protection. Preferences remain last-write-wins.

Open tabs refresh the pile and plan on storage changes and when returning to
the page. Sample times are recalculated as time passes, with a final check
inside the save lock. This remains a finite sample pool, not a live calendar.
Invalid stored collections are left untouched, and failed note saves preserve
the draft. These protections are not a backup; keep a text export when useful.

## Planning documents

Start with [Acta Diurna — a front for the Cairns](<docs/Acta Diurna - Cairns front.md>)
for this iteration's intent, implemented behaviour, preview images, verification
and localisation direction. The earlier concept and navigation notes remain
beside it; assignment criteria, screen contracts and Figma decisions also retain
the history of the training-planner scaffold.

Milestone 1 intentionally excludes reminders, real calendar integration,
accounts, analytics, and machine-learning recommendations.
