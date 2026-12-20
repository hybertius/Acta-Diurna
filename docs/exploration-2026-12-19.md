# Acta Diurna — exploration, 2026-12-19

*Written by Qoder from the current local sources and a conversation with Sloth. A place to keep the thoughts, not a promise to build everything below. The older records stay as they were.*

## Where the app stands

Acta Diurna has a useful small foundation: something to encounter from the Cairns, a private pile, a place to write, a planning path and the Tender Campfire. It is still a static, build-free app without dependencies or accounts.

The current local source agrees with the behaviour described in the [2026-12-16 snapshot](state-2026-12-16.md) and its [2026-12-17 addition](state-2026-12-17.md):

- Writing and kept excerpts stay in this browser. A draft checkpoint is saved explicitly; typing alone does not keep later changes.
- The JSON backup carries the pile, its source references and a kept checkpoint. It does not carry plans, preferences, unkept edits or fire logs. Import previews the file and offers stones and checkpoint separately, without silently replacing different existing work.
- Planning has a week view, an upcoming activity and saved plans, including earlier plans. Earlier plans say what was planned, not what was done.
- The planner still chooses among four training activities and generated sample times. It is not yet a general calendar where a visitor writes their own entry at their own time.
- The fire has its own free-text logs, shown newest first within a seven-day window. They live only in the browser that left them; older logs are pruned at a later visit. Nobody is reading someone else's logs through the app yet.
- Paths joins the archive, wiki and gallery. Planning is beside writing, not a qualification for it.

The implementation is in [app.js](../src/scripts/app.js), with the training data and time generation in [domain.js](../src/scripts/domain.js). The current writing backup already gives us useful preview, validation and separate-restoration patterns to reuse.

The snapshots contain dated test and publication reports. This review did not rerun the Acta tests or independently establish which revision its live site serves. Those reports remain historical evidence, not a new result.

## A general planner

### What Sloth chose

“Custom input fields” means writing ordinary entries of one's own, rather than designing a form with new field definitions. The aim is a lightweight planner beside a place to write notes.

### My recommendation

Rework the existing planner rather than maintain two separate planning interfaces. Keep its earlier training form in the project's history and records, and carry existing saved plans forward without losing their activity, date or time.

A small entry could have:

- What I am planning — a title.
- A date.
- An optional time.
- Optional notes.

That already accommodates training, studying, errands, making something and meeting someone. A walk needn't stop being a possible plan merely because it is no longer one of four fixed choices.

The week view and upcoming/earlier distinction are useful things to keep. The generated sample slots and equipment-based recommendations are the training-specific parts to reconsider. Recommendations needn't become general-purpose advice simply because entries become general-purpose.

I would also reconsider the weekly volume labels: the number of errands or appointments does not tell us how full a person's week feels. A plain count or calendar marker may be enough. This is a suggestion, not a decision to remove the existing summary.

### Still open

- Whether these four fields are enough, and whether a date is always required.
- What an entry without a time looks like, and how it appears among timed entries.
- Whether editing and moving a saved entry belong in the first pass.
- How the existing training plans move into the new storage shape.
- Whether any training suggestions are worth keeping as optional conveniences.

## Planning in the JSON backup

One private file containing writing and plans would make the app more useful without needing an account or automatic sync. Downloading a backup and returning with it is already an understandable action here.

My recommendation is to extend that deliberately, with a versioned format and an import path that still accepts existing writing backups. A new backup should name its contents plainly rather than continue promising “writing only” while carrying more.

Keep the existing discipline:

- Validate before writing anything.
- Preview what the file contains.
- Let the visitor restore writing, the checkpoint and plans separately.
- Preserve existing work; an identity conflict must not silently overwrite it.
- Report each part's actual result, including partial success.

`createWritingBackup`, `parseWritingBackup`, `mergeWritingStones` and the separate restoration functions in [app.js](../src/scripts/app.js) are the starting points, not a reason to invent a second backup system.

Whether planner preferences belong in that file is still open. Fire logs are a separate retention question, not something to include automatically while expanding planning backup.

The file remains unencrypted. It can contain personal plans and words, so “keep it private” still matters. Importing or downloading it must never become permission to publish its contents.

## A meeting place at the Tender Campfire

### What Sloth chose

Being “at the campfire” means entering its page. Anyone can come in and read; it does not mean an invited group, an account or being present at the same time as another visitor.

That fits the [original campfire purpose](campfire-draft.md): someone can find what an earlier sitter left, without arranging a simultaneous gathering. Reading alone still completes a visit.

### The visibility distinction

Keeping shared logs on the fire page, rather than distributing them through other app screens or feeds, gives the room a boundary in the interface. It does not make the words confidential. An open fire's logs are public, and a reader can copy them.

We should describe that honestly before a visitor leaves a shared log. Not listing a service endpoint elsewhere would not make its contents private either.

The current pile and local fire were written under a different promise: nothing is sent anywhere. Neither old logs nor imported writing should become public automatically. A future shared fire needs a clear, explicit action and updated wording wherever that promise changes.

### Steps toward sharing

1. **Set the publication boundary.** Make it clear who can read a shared log, how long it remains available and what pressing the button sends. Keep private writing separate.
2. **Decide the lifetime.** Seven days is a starting point, not a rule forever. Shared expiry must be enforced by the service, not just hidden in the browser; service logs and backups also need an honest retention policy. Copies already made by readers cannot be recalled.
3. **Decide removal and tending.** Consider how a writer removes their own log without requiring an account merely to read. A visitor's current “Clear the fire” action cannot become permission to erase everyone else's words. Reporting and keeper moderation need their own boundaries.
4. **Choose hosted storage and an endpoint.** Static Pages cannot share one browser's storage with another visitor. Choose a service after those rules are clear; no provider is selected here. Asynchronous reading does not require a real-time chat system.
5. **Protect the shared boundary.** Validate text on the server, retain plain-text rendering, limit submission sizes and frequency, and define what happens with spam or abusive posts. Do not require identifying information without a reason.
6. **Verify the experience.** Check consent, expiry, owner-only removal, moderation, failed or repeated submissions and an empty fire. A failed post should keep the words available to its writer and must not claim success. Existing private piles must remain untouched.

This is an implementation outline, not an implemented shared fire. There is also an ongoing responsibility to tend a public posting surface; adding storage alone does not settle that.

### One additional idea

Offer “Keep a copy in my pile” when leaving a shared log. That would let its writer retain their own words without making the fire's public lifetime permanent. It should be an explicit choice, not a second invisible save or an automatic archive of everyone else's logs.

## Refreshments along the Cairns

### The always-available route

Sloth liked the suggestion that nobody should have to earn a drink. This pass therefore adds an unconditional **Need refreshments?** link to the Cairns footer, on a quiet line beneath the existing exit and pile routes.

It leads to the gallery's [A Stand At The Fork — Lemonade and Tea](https://hybertius.github.io/L.O.R.E-Cairns-Gallery/#room-stand-at-the-fork), in the same tab. There is no reading threshold, timer, popup or tracking. “Always available” means present from the first visit in the footer, not floating over the words.

The link belongs around the stones, not inside them. The original exit and pile routes stay together, carrying the reasons recorded in [reader-routes.md](reader-routes.md).

The gallery also gets a small local fix: incoming room anchors are followed after the asynchronously loaded rooms have rendered. In this browser check, the live gallery had loaded the stand room but stayed at the top. Its existing direct-picture behaviour is preserved. Publishing that fix remains a separate step; locally adding the link or fixing the gallery is not a live publication.

### The reading cue remains an idea

The earlier idea still has a place: after roughly five to ten distinct Cairn pages in one visit, a small dismissible “Need refreshments?” invitation could appear. Seven is a possible starting point, not a chosen requirement.

Page visits would not prove reading. They could provide a gentle cue without a visible score, a completion claim or a judgment that someone has read enough.

If we implement that later, I would keep the counter local to the session, exclude navigation/utility pages and repeat visits, and send no analytics. Dismissing the invitation should leave it quiet for that visit. What counts as a Cairn, and what “in a row” means when someone passes through the index, remain questions to settle.

The permanent route means that cue need not be the only door to the stand.

## What is settled, and what isn't

Settled in this conversation: a dated note; ordinary custom planner entries as the direction to explore; an open, asynchronous shared-fire direction; the always-available refreshments link; and a small local gallery fix for incoming room anchors.

Not implemented by this pass: the general planner, expanded backup, shared fire or reading-count invitation. Their details remain proposals and questions above. No hosting provider, new public identity requirement, commit, push or deployment follows from writing this note.

## Follow-up — 2026-12-20: a general planner and reusable activities

The earlier sections record the discussion before implementation. Sloth then
approved all five planner steps: preserve a runnable version, make entries
general, retain the useful interface and storage safeguards, carry existing
bookings forward, and include plans in the JSON backup. The extra folder is for
preservation and inspiration, not merely a place for discarded fragments.

The [training build](<../Older Builds/2026-12-19-training-planner/PRESERVATION.md>)
preserves the original source, assets, tests and supporting records. The
[first general build](<../Older Builds/2026-12-20-general-planner/PRESERVATION.md>)
preserves the next state before reusable activities were added. Their notes link
the decisions to frozen code on both sides, so later edits do not make the
references point to unrelated lines.

General plans now have their own title, date, optional time, notes and stable ID.
The week view and upcoming/earlier lists remain; earlier plans are still not a
record of what was done. The old training collection is validated and copied
under locks, left untouched, and not reimported merely because a migrated plan
was removed. Sample times, equipment questions and recommendations are out of
the active interface but available in the training build.

### What saved categories means here

Sloth clarified that these should be reusable activities with a name and
optional usual notes, rather than grouping tags attached to different plan
titles. The first implementation is a small **Saved activities** list inside
Planning, preserving the current homey interface rather than adding a new page.

- **Keep activity** stores the form's name and notes, independently of its date
  and time. It does not add a plan. Unchanged words do not create another copy;
  different words can be kept as another template.
- **Use** fills the name and notes, leaving the selected date/time alone. If the
  form already has different words, an in-place choice asks whether to keep
  those words or use the saved activity.
- **Remove** uses the same explicit confirmation and stale-target protection
  as plans. Existing plans and words copied into the form are not changed.
- Saved activities are independent templates. There is no live reference that
  would rewrite older plans when a template is removed or another is kept.

The implementation is in [app.js](../src/scripts/app.js), particularly
`saveSavedActivities`, `readExpectedActivity`, `applySavedActivity` and
`renderSavedActivities`. Copy lives in [locale.js](../src/scripts/locale.js)
and the existing visual system continues in
[screens.css](../src/styles/screens.css).

### JSON and data boundaries

The current backup is `acta-diurna-backup`, version 3. Its `activities` array
contains `{id, title, notes}` records, alongside saved plans, writing, source
references and the kept checkpoint. A template contains no date or time.

Choosing a file previews its contents. Activities, plans, stones and checkpoint
are restored separately; one part succeeding does not promise another did.
Matching identities are skipped and conflicting identities are not overwritten.
Earlier version 1 writing files and version 2 general files still import without
clearing or inventing activities they did not include. The parser and separate
restore functions are also in [app.js](../src/scripts/app.js).

Nothing is uploaded or automatically shared. Backups remain private,
unencrypted files. Unfinished form edits, preferences, language and fire logs
are still outside the backup. The shared fire and reading-count refreshments
cue remain proposals, not parts of this implementation.

### Verification is separate from publication

The original training suite passed from its preserved directory. The first
general build passed its 67 checks, including migration and separate restoration,
and its copied tests run with a sibling-snapshot path adjustment. The current
suite passes 87 checks covering reusable activity keeping, use, confirmation,
deletion, literal rendering, concurrent updates and versioned backup round-trips.
The current preview also shows Keep activity and Saved activities without console
errors. These are automated and structural results, not a claim that every
native browser interaction was verified.

A saved untimed plan, migration with unchanged original storage, and selected-file
backup preview were observed in the built-in Browser. Subsequent native actions
and screenshots were limited because Qoder reported the pages as hidden, despite
page selection. Those unconfirmed native restore and narrow-screen visual checks
are not represented as passing results. Automated checks are not a substitute
for a visitor's browser walk.

The Cairns refreshments link and gallery anchor fix were separately committed
and pushed in this conversation. Acta's source and these notes remain local;
no Acta commit, push or deployment was authorized by implementing this work.

### Pinned for the next browser walk — 2026-12-20

Sloth subsequently approved committing and pushing the Acta work, with the
remaining browser checks deferred so we can stop for the evening. Acta's push
does not deploy its app; publication remains a separate manual action.

- [x] Verify native Keep activity, Use and Remove actions in a visible browser,
  including cancelling replacement of unfinished words and preserving date/time.
- [x] Download a real version 3 JSON backup, reopen it, and restore activities,
  plans, stones and checkpoint separately without overwriting existing work.
- [x] Walk through keyboard focus, Tab/Enter and in-place confirmations in both
  English and Swedish.
- [x] Check narrow layouts at 320 and 375 pixels, desktop layout and screenshots
  with saved activities, long names and multiline notes.

These are deferred manual checks, not failing automated tests. The 87 current
checks and the preserved builds' original checks passed.

## Native browser walk — 2026-12-20 evening (Playwright)

The four pinned checks above were run in a real browser through the Playwright
connector, against a local server on a fresh port with storage cleared first.
The findings add to the pinned list; they do not change what was decided there.

**Keep / Use / Remove — pass.** Keeping an activity wrote only to the activities
store; the plan count stayed at zero and a distinct date and time in the form
were untouched, and the status line read "…is kept for reuse. No plan was
added." While the words were unchanged the Keep button disabled itself to
"Activity kept", so a duplicate could not be made; changing the words
re-enabled it and kept a second, separately identified template. Using an
activity while the form held different words opened the in-place choice —
Cancelling kept the scratch words, Confirming replaced them and left the date
and time intact. Removing first showed a prompt stating plans stay as they are;
Cancelling wrote nothing, and Confirming removed only that template while a
plan already built from it remained ("Existing plans are unchanged").

**Version 3 backup round-trip — pass.** The real Download backup button produced
a `version: 3` file (verified against the browser's captured download) and
reported "Nothing was uploaded." Re-selecting that same file over non-empty
storage previewed the four parts separately; restoring stones, plans, activities
and checkpoint each skipped the matching records ("0 new … restored. Matching
records already here were kept") without duplication. A hand-made file holding
the same stone id with different words was rejected for that part only —
"A stone with the same ID contains different words or metadata. The pile was
left unchanged" — and the stored stone kept its original text.

**Keyboard confirmations, English and Swedish — pass.** With a remove
confirmation open, Enter on the focused Cancel button closed it and wrote
nothing; Tab to "Yes, remove activity" then Enter completed the removal. The
same flow in Swedish showed the translated prompt and buttons ("Behåll den
sparade aktiviteten" / "Ja, ta bort aktiviteten") and gave a Swedish status line.

**Narrow layouts — one real defect found.** Long activity names and multiline
notes, including an unbreakable token, wrap inside their cards at 320, 375 and
desktop because the note text uses `overflow-wrap: anywhere`. The header
navigation, however, overflows horizontally below about 540px:
`.top-navigation` is a single-row flex with no `flex-wrap`, so the five buttons
run past the viewport (at 320px the document scroll width was 336 against a
client width of 305; at 375px it was 362 against 360). This is the
wrap-versus-type-scale question left open on 2026-12-19. The simplest fix is to
let `.top-navigation` wrap onto two centred rows at the narrowest widths rather
than shrink the type further, but it is a visual choice and is left for Sloth.
Screenshots were taken at 320, 375 and 1280 CSS pixels.

Screenshots and any temporary backup files were kept outside the repository.
Nothing was committed, pushed or deployed in this walk.

## Follow-up — 2026-12-20: a quiet state and hosting check

At source `040ec39`, the local reliability run passed 87/87 checks (Node 26;
the publication workflow uses Node 24). Home and Planning opened on a fresh
local origin. Planning had 0px horizontal overflow at both 320px and 375px,
with the five navigation buttons wrapping onto two rows.

The header defect recorded above is now fixed in
[screens.css](../src/styles/screens.css). The later entry in
[browser-smoke-checks.md](browser-smoke-checks.md) keeps the correction beside
the earlier finding.

The latest verified [manual publication](https://github.com/hybertius/Acta-Diurna/actions/runs/50613194430)
is still at `66f16d6`. The only app-code difference from that build to the
checked source is the navigation CSS rule. Publishing it remains a separate
manual action; no deployment was started in this check.

Sloth chose to keep GitHub Pages as sufficient for now. This was a periodic
check-in, not a request to migrate hosting or add shared storage.
