# Acta Diurna

A local prototype for a quiet place in the day: encounter a small Cairns
excerpt, fetch another, keep it privately, or write a stone of your own.
The training planner remains a separate path, alongside links to the archive
and its guide. English is the default interface, with Swedish available from
the language choice. The forest-and-paper palette stays; source excerpts and
personal notes remain in their original words.

## Current update — 2026-12-20

The planner keeps its general form and adds a small **Saved activities** list.
Fill in a name and usual notes, then choose **Keep activity** before or instead
of **Save plan**. Keeping an activity stores only its name and notes; it does
not schedule anything or remember the date/time. Keeping unchanged words again
does not add a duplicate. Changed words can be kept as another template.

**Use** fills the name and notes while leaving the selected date/time alone.
If those fields already contain different words, the app asks before replacing
them. **Remove** asks in place and never changes plans already created from the
activity. Plans are independent copies, not live links to a template.

The current JSON format is `acta-diurna-backup`, version 3. It includes saved
activities alongside plans, stones, source references and the kept checkpoint.
Preview the file and restore **activities**, **plans**, **stones** and the
**checkpoint** separately. Matching IDs are skipped; different words under the
same ID stop that part without overwriting existing data. Version 1 writing
backups and version 2 general backups still import, without inventing or
replacing saved activities that those files did not contain.

Saved activities use `acta-diurna.activities.v1` in this browser's localStorage.
They are not uploaded. Backups remain unencrypted, and unfinished forms,
preferences, interface language and fire logs are still excluded.

The [first general planner](<Older Builds/2026-12-20-general-planner/PRESERVATION.md>)
is preserved before this extension, beside the
[training planner](<Older Builds/2026-12-19-training-planner/PRESERVATION.md>).
Both are runnable, with notes pointing to their own code. The
[exploration record](docs/exploration-2026-12-19.md) keeps these later decisions
beside the earlier discussion. This update supersedes the version 2 description
below; older checkpoint wording stays intact.

## Current update — 2026-12-19

Planning now accepts your own title, date, optional time and notes. Several plans
can share a time; an untimed plan stays upcoming throughout its date. The week
view, upcoming/earlier lists, explicit saving and safe removal remain. The training
recommendation and sample-time flow is preserved, not discarded, in
[Older Builds — training planner](<Older Builds/2026-12-19-training-planner/PRESERVATION.md>).
That runnable snapshot links the decisions to both the archived code and its
current counterparts. It is also a place to return for inspiration.

Existing training bookings are copied into `acta-diurna.plans.v1` under locks,
with stable identities and their original activity titles, dates and times.
Their old storage is left untouched. The new collection remains authoritative
when empty, so removed plans do not reappear. Reload older active tabs after
updating; use a separate port when running the archived prototype.

**Download backup**, available from Planning and My pile, now includes saved
plans, stones, source references and the kept checkpoint. The current format is
`acta-diurna-backup`, version 2; original `acta-diurna-writing` version 1 files
still import. Preview first, then restore plans, stones and checkpoint separately.
Matching records are skipped; different records with the same ID are never
silently replaced. Unfinished forms, preferences, language and fire logs are not
included. Files remain unencrypted and private; nothing is uploaded.

Unfinished planner fields stay in the open app through navigation, language
changes and cross-tab refresh, but are not autosaved. Closing or reloading can
lose them; Save plan is the explicit keeping action.

The paragraphs below retain earlier checkpoints. This dated update supersedes
their descriptions of sample-only planning and writing-only JSON backups.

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

## Prepare a shareable static package

2026-12-16: a local preparation step for the first GitHub Pages marker; no
hosting configuration, upload or deployment is performed by this command.

Run `node tools/prepare-static.mjs` to create `dist/` with a root `index.html`,
modules, styles and an explicit list of the app's images. The copied modules'
image paths are adjusted for the root entry; the source remains unchanged.
Only these application files and an empty `.nojekyll` marker are included:
no docs, debriefs, local tooling, credentials or browser writing.

The destination must not already exist, so preparation cannot overwrite an
existing folder or carry stale files into the package. For another preparation,
create the ignored `build/` folder if needed and pass a fresh path below it,
for example `node tools/prepare-static.mjs build/static-next`. Keep generated
output out of commits.

Preview the default package with
`python -m http.server 8770 --bind 127.0.0.1 --directory dist`, then open
`http://127.0.0.1:8770/`. A changed host or port is a different storage origin;
bring existing writing deliberately through a backup rather than expecting it
to appear. Same-origin tabs share saved stones, plans and the kept checkpoint,
not their unfinished writing or route.

Before deployment, walk through arrival and excerpt browsing, optional writing,
checkpoint and reload, backup preview and separate restoration, English/Swedish,
the existing sample-planning flow, source links and storage boundaries. Check
both the root entry and a project-style subpath, plus narrow-screen layout and
a fresh page with JavaScript disabled. The latter displays an explanatory
message instead of an empty screen. Custom activities, planner exports and a
new Cairns connection remain later work.

Local acceptance, 2026-12-16: all 98 automated tests pass. Browser checks covered
excerpt cycling and saving, literal multilingual writing, checkpoints and reload,
language switching, shared saved writing with independent unfinished edits,
text/JSON download payloads, separate restoration, duplicate imports and invalid
or conflicting files. The existing booking flow, Back, language switching during
review, removal cancellation and confirmation passed without disturbing writing.
Root and project-subpath loading passed; all five source/path links returned 200.
There was no horizontal overflow in 42 embedded-viewport checks at 320, 375 and
1280 pixels in both locales, including populated piles. The fallback was checked
in a fresh sandboxed frame with script execution disabled, not by changing an
extension's settings. Test writing stayed on separate local origins; existing
visitor writing was left untouched. No hosting configuration or deployment was
performed.

## Manual GitHub Pages deployment

2026-12-16: [the workflow](.github/workflows/publish-static.yml) is prepared
locally. It runs only through **Run workflow** on `master`, checks the tests,
prepares the app-only package, and uploads only `dist/`. It does not run on
pushes or pull requests. Official actions are pinned to full commit revisions;
the preparation job has read-only permissions, while the deployment job alone
gets Pages and identity-token write permissions.

After the preparation changes are committed and pushed, choose **Settings →
Pages → Build and deployment → Source → GitHub Actions** in the repository.
Skip the suggested templates; do not publish the repository root or docs folder.
When deployment is agreed, open **Actions → Publish static site → Run workflow**
and select `master`. Selecting GitHub Actions as the source or pushing these
files does not itself trigger this workflow.

A local guard test checks the manual trigger, branch restriction, artifact path,
action pins and permission separation; the full suite now has 99 cases. The
workflow has not yet run on GitHub, and this preparation does not configure the
remote repository or publish the site.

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
training-planner scaffold. The campfire contract — drafted and implemented on
2026-12-17 as the `#fire` route — lives in
[campfire-draft.md](docs/campfire-draft.md), and forwarded visitor words are
kept in [user-feedback.md](docs/user-feedback.md).

2026-12-17: a second dated snapshot,
[Acta Diurna — state of the app, 2026-12-17](docs/state-2026-12-17.md), sits
beside the first and records what changed since: publication, the fire, the
gallery path and the narrow-screen type floor. The reasons behind the marked
routes between the archive, the wiki, the gallery and this app are kept in
[reader-routes.md](docs/reader-routes.md).

Milestone 1 intentionally excludes reminders, real calendar integration,
accounts, analytics, and machine-learning recommendations.
