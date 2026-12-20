# Milestones

## Stone for today — 2026-12-08

The Cairns-facing home, private pile, writing surface and archive paths are
implemented. Planning is an optional neighbouring screen, not the entrance or
a measure of participation. The earlier planner milestones below retain their
history; their original "Home" integration now lives in **Planera**.

The reliability pass preserves the existing storage formats and adds:

- Locked read-modify-write saves for stones and bookings across tabs.
- Duplicate-excerpt protection and safe deletion without resurrecting old data.
- Visible conflicts for competing bookings and stale reset confirmations.
- Fresh sample times and a final time check inside the save lock.
- Cross-tab and return-to-page refresh without replacing an active draft.
- Dependency-free regression tests and isolated browser verification.

Run `node --test tests/reliability.test.mjs`; see the README for browser
requirements and the known-quirks record for verification scope and remaining
limits. No public sharing, accounts, notifications or live calendar were added.

The English-first localisation pass is implemented and browser-verified.
English is the default; Swedish remains a selectable locale, including the
weekly summary. Attributed source material stays separate from interface copy.

The third piece is Milestone 6A: saved plans are reachable inside Planning, and
one booking can be removed after explicit confirmation without replacing the
rest of the plan. The full 58-test suite and final browser checks pass. This is
today's stopping point for a checkpoint push, not a start on another feature.

### What we can pick up together

The next candidate is **6B: reschedule one booking**. Keep the chosen activity,
choose another available sample time, and keep the original slot booked until
the replacement is confirmed successfully. The existing list gives that action
a place to live; no rescheduling control is present yet.

Then complete **6C** for both kinds of change: storage, slot availability,
calendar markers, the next activity and weekly facts must agree, including when
another tab changes the plan. Removal is covered in this checkpoint;
rescheduling still needs its own implementation and verification.

English and Swedish are available; Simplified Chinese remains a later locale.
A shared mountain, accounts, reminders and real calendar integration remain
separate decisions. None is required to make this a useful place to arrive.

## Follow-up — 2026-12-16

After the 2026-12-08 checkpoint, two additions were built together and pushed:

- **Explicit local draft checkpoints** (commit `6eb21eb`) — keep unfinished
  writing across visits only when deliberately saved, without adding it to the
  private pile or overwriting another tab's checkpoint.
- **Recoverable writing backups** (commit `9793413`) — a versioned JSON writing
  backup with previewed, per-part, additive restore that preserves existing
  records and reports conflicts.

The automated suite is now 96 cases (the 2026-12-08 note above stopped at 58).
Milestone 6B (reschedule one booking) is still the named next candidate and has
not been started; the notes above stay as written. A current snapshot is in
[state-2026-12-16.md](./state-2026-12-16.md).

## Milestone 4 - Weekly Guidance

Milestone 4 separates weekly awareness into small, independently verifiable
layers. The planner can gain meaning and presentation without combining facts,
copy, storage, and Home layout in one step.

See [Known Planner Quirks](./known-quirks.md) for prioritized prototype
limitations and usability issues.

## Milestone 4A - Facts

Status: complete.

4A derives one factual summary from the current local Monday-to-Sunday week:

```js
{
  activitiesThisWeek: 3,
  label: "Steady Activity"
}
```

The label describes planning volume only:

- `Open Horizon`: 0 activities
- `Light Activity`: 1-2 activities
- `Steady Activity`: 3-4 activities
- `High Activity`: 5-6 activities
- `Full Week`: 7 or more activities

The count ignores other weeks. The labels are not targets, intensity ratings,
daily-coverage claims, stopping points, or booking restrictions.

4A adds no guidance copy and no Home interface.

## Milestone 4B - Meaning

Status: complete.

Purpose: turn the 4A summary into one deterministic, factual English sentence
without rendering it or changing the booking flow.

The guidance function:

- Accepts a valid awareness summary.
- Returns `{ key: "weekly-activity-count", message }`.
- Uses singular wording for one activity and plural wording otherwise.
- Makes no assumptions about activity intensity, capacity, or how the week
  feels.
- Does not prevent or discourage another booking.

4B itself remains domain-only and side-effect-free, with canonical English
output. The planning screen now localises its presentation through the
Milestone 7 catalogue, including the weekly heading, label and guidance.

## Milestone 4C - Presentation

Status: complete.

Purpose: create a reusable weekly-awareness component that receives 4A facts and
4B guidance.

The component:

- Renders a weekly heading, count, category label, and guidance sentence.
- Handles zero and larger counts.
- Uses existing tokens, spacing, and semantic text.
- Contains no storage access, date calculation, or copy-selection logic.
- Lives in a standalone module so its rendered output can be verified without
  changing the Home screen.

4C remains a component-only renderer. Milestone 4D mounts that existing component
on Home without moving storage, date, or copy-selection logic into it.

## Milestone 4D - Home integration

Status: complete.

Purpose: place the reviewed component in Home and derive it from saved bookings.

The summary:

- Appears automatically after a booking and after refresh.
- Recalculates from the existing local booking data.
- Sits after the week calendar and upcoming-activity card, before the primary
  action.
- Preserves the existing booking flow and keyboard focus behavior.

4D has no new persistence path and adds no interactive controls.

## Milestone 4E - Weekly transition verification

Status: verified, 2026-12-08.

Regression tests cover the cases below. Isolated browser checks also exercised
booking and back navigation, Sunday-to-Monday refresh, an expired selection,
and the principal screens at 320 and 375 pixels.

Purpose: verify the summary remains factual as dates and stored data change.

Check:

- No bookings in the current week
- Bookings in earlier or later weeks
- Movement from Sunday to Monday
- Booking and refresh behavior
- Counts above seven

## Milestone 5 - In-flow Back Navigation

Status: implemented in the Cairns-front iteration; rechecked 2026-12-08.

Purpose: let the user move back one step in the unconfirmed booking flow using
a back-arrow button in the upper-left corner.

The back destinations are:

- Available times to Planera
- Choose activity to available times
- Confirmation to choose activity

Back navigation preserves selections that remain valid. If the user changes an
earlier choice, only later choices that no longer apply are cleared. Going back
does not save or change any scheduled activity. Each button has an accessible
name that identifies its destination and returns focus to the preserved choice
or the destination heading.

## Milestone 6 - Plan Flexibility

Purpose: let the user change an existing plan without treating the change as a
failure.

### Milestone 6A - Remove one booking

Status: complete and browser-verified, 2026-12-08.

Planning now lists upcoming bookings first and earlier plans separately, with
full dates including the year. Earlier plans are not marked as completed. The
Cairns home has no new list or removal controls.

The user can remove one scheduled activity while keeping every other booking
unchanged. Confirmation happens in the page, initially focusing the option to
keep the plan. The locked save re-reads the collection and checks the chosen
record; unrelated additions survive and a changed target requires fresh review.
Removing a missing target is a no-write operation with an explicit notice.

The acceptance checks are:

- Ask for calm, explicit confirmation.
- Remove only the chosen booking.
- Return its sample time slot to availability.
- Persist the updated plan after refresh.
- Avoid failure language or guilt.

### Milestone 6B - Reschedule one booking

Let the user move an existing activity to another available sample time while
preserving the activity identity and the rest of the plan. The old slot remains
booked until the replacement is confirmed.

### Milestone 6C - Plan-change reconciliation

Status: removal checks verified; rescheduling checks remain pending.

Verify that removal and rescheduling update persistence, available slots, the
Home calendar, and the Milestone 4 summary without disturbing unrelated
bookings. Removing the final booking should produce an intentional zero-count
state.

## Milestone 7 - English Language Consistency

Status: complete and browser-verified, 2026-12-08.

English is the default interface, and Swedish is a complete selectable locale.
The shared catalogue separates interface messages from attributed material.
Switching language keeps drafts and valid booking choices; no existing stored
collection changes shape. The original planner recommendation order is fixed
independently of translated activity names.

The acceptance checks are:

- Translate all visible interface copy, including booking, recommendations,
  calendar labels, empty states, errors, and weekly guidance.
- Set the document language and format dates and times for the selected locale.
- Keep accessible names, validation messages and announcements in that locale,
  with English as the default.
- Preserve the existing calm, non-judgmental voice and domain/display-copy
  boundary.
- Leave planner behavior, booking flow, and stored-data shape unchanged.
- Verify the key screens and booking flow in both locales at desktop and mobile
  widths, with no unintended mixed interface copy; language names, original
  excerpts and personal writing retain their own words.

This is product-language work, not a new planner capability.

## Milestone 8 - Integration Readiness

Only after plan changes and language behavior are stable, decide whether the
prototype should connect to reminders or a real calendar. Accounts, analytics,
and machine-learning recommendations remain separate product decisions.

## Dependency flow

The original planner sequence was 4A facts, 4B meaning, 4C presentation and
4D Home integration, followed by 4E verification and Milestone 5 back
navigation. Those layers now sit within the Cairns-front structure. The
current checkpoint above records Milestone 7 language work; Milestone 6 plan
flexibility remains separate. External integration is still undecided.

This preserves the useful separation of:

```text
Facts + Meaning + Presentation
```

The final sum is assembled in stages rather than treated as one indivisible UI
decision.

## Current layer — 2026-12-20

The earlier definitions remain a record of the training planner. The active
planner now has a title, date, optional time and notes, with independent plan
IDs. These refreshed criteria do not bring back sample-time availability,
recommendation ranking or the retired booking wizard.

### Agreed order

1. **Reader's round trip:** walk arrival, reading, optional keeping and writing,
   an explicit draft checkpoint, backup and return. Use fresh local origins and
   disposable words, not a real pile or a public submission.
2. **General plan editing:** implement and verify the refreshed 6B/6C below.
3. **Campfire boundaries:** review visibility, retention and removal before any
   separate decision about shared storage.

The reader's round trip was checked locally on 2026-12-20; its bounded results
are in [browser-smoke-checks.md](browser-smoke-checks.md). General plan editing
is next.

### Milestone 6B — Edit or move one general plan

Status: criteria refreshed; implementation not started.

Let a visitor change one saved plan inside Planning without deleting and
recreating it.

Acceptance criteria:

- Edit its title, date, optional time and notes while retaining the same plan ID.
- Keep the stored original unchanged until an explicit save. Cancelling or
  navigating away does not save the edit.
- Preserve unfinished new-plan and writing fields rather than replacing them
  when an existing plan is opened for editing.
- Validate the edited fields using the current plan rules. Read the target again
  under its storage lock; a changed or deleted target must not be overwritten or
  resurrected. Failed saves keep the edited words available for review or retry.
- Change only that plan. Other plans, saved activity templates, the private pile,
  draft checkpoints and fire logs remain untouched.
- Continue allowing separate plans at the same date and time. An absent time
  stays optional; there is no sample-slot reservation to release.

### Milestone 6C — Reconcile general plan changes

Status: removal is covered; editing and moving still need verification.

Keep the existing views consistent with the saved plans after creation, removal,
editing, moving or restoration.

Acceptance criteria:

- Recalculate calendar markers, the current-week count, the next upcoming plan,
  and the upcoming/earlier lists, including moves across week boundaries.
- Preserve the current presentation: weekly counts stay in Planning; Home may
  show the upcoming plan. Earlier plans are not completion or failure records.
- Cross-tab changes and queued saves preserve unrelated records and unfinished
  fields. Conflicting edits require fresh review, not silent replacement.
- Version 3 backups retain the edited plan's ID and fields. Matching restores
  remain idempotent; older same-ID/different-content records remain conflicts.
- Verify cancellation, invalid fields, failed and stale saves, a deleted target,
  moves within and between weeks, removing a time, and the final zero-plan state.
- Check keyboard focus, English/Swedish copy and narrow layouts without adding
  accounts, reminders, calendar integration or a new storage format.
