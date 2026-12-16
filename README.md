# Acta Diurna

A local prototype for a quiet place in the day: encounter a small Cairns
excerpt, fetch another, keep it privately, or write a stone of your own.
The training planner remains a separate path, alongside links to the archive
and its guide. English is the default interface, with Swedish available from
the language choice. The forest-and-paper palette stays; source excerpts and
personal notes remain in their original words.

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

- **Home / Dagen:** three attributed excerpts; manual browsing and private saving.
- **My pile / Min hög:** saved excerpts and personal notes, deletion with an
  in-page confirmation, and a plain-text export that keeps source attribution.
- **Planning / Planera:** the sample activity flow, with back navigation,
  selection preservation and a list of saved plans. One booking can be removed
  after in-page confirmation; other plans and preferences stay intact.
- **Paths / Stigarna:** links to the original Cairns archive and wiki, with an explicit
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
Uncheckpointed writing survives navigation within the open app, not a page reload.
Use **Keep draft for later** to save a checkpoint separately in
`acta-diurna.draft.v1`; opening the app restores those words. Later edits are not
kept automatically, and keeping a checkpoint adds nothing to the private pile.
Saving the stone clears its unchanged checkpoint; a newer checkpoint from another
tab is left alone. Failed checkpoint saves retain the current words and report a
warning. Checkpoints stay in this browser, not across devices, and clearing browser
data removes them too.
Available times and activities are sample data. Local storage is not a promise
that the application itself can be reloaded offline.

## Recoverable writing backups

In **My pile**, use **Download writing backup** for a versioned UTF-8 JSON file
containing the private stones, their original IDs and dates, source-reference
metadata, and the explicitly kept draft checkpoint. Uncheckpointed edits, plans,
preferences and interface language are not included. The existing text copy remains
available for reading; it is not a recoverable JSON backup.

Choose a writing backup to preview it, then restore stones and the checkpoint
separately. Matching stone IDs are skipped when their contents match; differing
contents stop that part without overwriting the pile. A different existing
checkpoint is never replaced, and unfinished words in the current tab stay intact.
Each part is saved under its own storage lock; restoring one does not promise that
the other succeeded. Invalid files or unreadable storage are left untouched.

The format is `acta-diurna-writing`, version 1. Source-reference snapshots remain
readable in the file; restoration accepts the app's current known excerpt IDs.
Files are unencrypted and should be kept private. Nothing is uploaded, and hashing
is left to the user's own tools and choice.

## Interface language

Choose **English** or **Svenska** in the shared header. English is the default;
the chosen locale is saved separately in `acta-diurna.locale.v1`. Other open
tabs keep their current language until you change it there or reload. A failed
preference save leaves the chosen language active for the visit, with a warning.

Changing language preserves the current route, valid booking choices, draft
and stored collections. Excerpts, titles, authors, source links and personal
words are never translated by this control. Export headings follow the locale;
the exported words and attribution stay original, with ISO saved timestamps.
Dates use `en-GB` or `sv-SE`, times remain 24-hour, and weeks still start Monday.

Interface copy lives in `src/scripts/locale.js`. Planner display metadata refers
to message keys; fixed tie-breaking keeps recommendations independent of the
language. No localisation library or build step is added. Simplified Chinese
remains a future pass, not an available locale yet.

## Reliability checks

Run `node --test tests/reliability.test.mjs` with Node.js 24. No dependency
installation is needed. The tests execute the application logic in isolated
browser-like contexts sharing storage and a lock queue. They also cover locale
catalogue parity, language persistence and failure states, translated screens,
draft/selection preservation and unchanged recommendation order. Actual browser
checks are still needed for rendering, keyboard focus and native cross-tab events.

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
and localisation direction. For a dated snapshot of the app as it stands after
the 2026-12-16 checkpoint and backup work, see
[Acta Diurna — state of the app, 2026-12-16](docs/state-2026-12-16.md). The
earlier concept and navigation notes remain beside it; assignment criteria,
screen contracts and Figma decisions also retain the history of the
training-planner scaffold.

Milestone 1 intentionally excludes reminders, real calendar integration,
accounts, analytics, and machine-learning recommendations.
