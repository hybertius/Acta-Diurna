# Known Prototype Quirks

Updated 2026-12-08 after the reliability pass. This is a current-state tracker;
the [milestone roadmap](./Milestones.md) retains the planner's development order.
The planner's former Home is now **Planera**, beside the Cairns-facing home.

## 1. Two open tabs could overwrite saved bookings or stones

**Status:** Fixed in the reliability pass; regression-covered.

The earlier checks reproduced lost bookings, and this pass also reproduced a
lost private stone. Bookings and stones now re-read and validate stored data
inside a same-origin Web Lock before making a targeted change. Distinct saves
survive; duplicate excerpts are not added twice; removals do not resurrect old
data or erase unrelated stones. A competing booking gets a visible conflict.
A stale reset confirmation cannot erase a plan changed by another tab.

**Boundary:** All writing tabs must run the updated app. Reload older open
tabs. Web Locks requires a supporting browser on HTTPS or localhost; without
it, saving stops with a visible warning. Preferences remain last-write-wins.
Browser data can still be cleared, and this protection is not a backup.

## 2. A long-open tab could save a time that had passed

**Status:** Fixed in the reliability pass; regression-covered.

The rolling sample pool is recalculated when needed. Visible pages check for
changes every 30 seconds and on return; the save transaction checks time again
after acquiring its lock. Expired choices are cleared with an explanation.
Clock checks also update the date, upcoming activity and current-week summary.
An unchanged refresh does not redraw the reading surface, and a draft editor
is not replaced when another tab updates storage.

## 3. Later bookings were hard to find in Planera

**Status:** Resolved in Milestone 6A, 2026-12-08; browser-verified.

Planning now lists all saved bookings, with upcoming times in chronological
order and earlier plans newest-first. Each date includes its year. Earlier
plans are not presented as a completion record. The existing next-activity card
remains an overview; the Cairns-facing home has no new list or removal controls.

Removing one booking uses in-page confirmation and a fresh locked storage read.
Only the unchanged chosen record is removed. Unrelated saves survive, and a
changed target requires fresh review. Removing a past plan does not recreate
an expired sample time. Rescheduling remains a separate, unimplemented step.

## 4. Available times did not show dates

**Status:** Resolved in the Cairns-front iteration.

Time choices, their accessible names and booking review include dates as well
as weekdays. This remains sample data, not a real calendar integration.

## 5. The sample time pool can run out

**Status:** Intentional prototype limit.

The pool contains ten future sample slots and displays up to five unbooked
choices. Booking does not create unlimited replacements. The pool moves as
time passes, now without requiring a reload. A still-valid selected time stays
visible even if another tab makes earlier slots available.

The empty state says that all example times are booked and existing plans
remain. Reset explicitly asks before removing saved activities; a concurrent
change cancels that reset rather than silently deleting unseen work.

## 6. Booking previously had no in-app Back button

**Status:** Resolved in the Cairns-front iteration; rechecked in this pass.

Back returns from review to activities, activities to times, and times to
Planera. Valid selections survive; choosing a different time clears downstream
choices. No booking is saved by going back.

## 7. A zero weekly count can appear alongside an upcoming booking

**Status:** Expected behavior; boundary checks now covered.

The summary counts the current local Monday-to-Sunday week. A later booking
can be upcoming without contributing to this week's count or calendar marks.
Counts above seven are valid. Clearer wording remains a possible improvement,
not a reason to change the meaning of the count.

## 8. The interface mixed Swedish and English

**Status:** Resolved in the 2026-12-08 localisation pass; browser-verified.

English is now the default interface, with a Swedish language choice available
on every screen. Interface messages, dates, accessible names, announcements and
weekly summary copy use the chosen locale. Source excerpts and personal writing
remain unchanged. Simplified Chinese remains a future locale, not a partially
translated option.

## Verification

Run `node --test tests/reliability.test.mjs` with Node.js 24. The tests execute
the real application logic with isolated mock DOMs, a shared storage object,
a lock queue and controlled clocks. They cover concurrent and stale writes,
duplicates, deletion, corrupt data, unavailable locks, quota failure, draft
retention, resets, selection preservation and weekly counts/boundaries.
They do not substitute for a browser's DOM, lock implementation or event loop.

Isolated browser checks in this pass covered two saves queued behind a native
cross-tab lock, deletion cancellation/confirmation, and an active draft whose
DOM node, caret and focus survived another tab's removal. Checks also covered
booking/back navigation, keyboard selection and Back with visible focus, a
simulated quota failure with a preserved draft, literal markup and Unicode,
Sunday-to-Monday refresh, expired-time rejection, and the principal screens in
320- and 375-pixel frames. No unexpected browser errors appeared after reload.
Existing regular-origin user data was not changed. No public submission or
external integration was performed.

The subsequent localisation pass added browser checks for switching languages
during a multilingual draft, time selection, activity selection and booking
review; original words, choices and recommendation order stayed intact. Keyboard
switching retained visible focus and updated document language and announcements.
Reload preserved the locale and collections. A simulated locale-save failure
left the chosen language active with a warning. English and Swedish export
payloads retained original words and attribution; the test intercepted the
payload rather than checking a saved operating-system file.

Both locales were checked across the main screens at 320, 375 and 1280 pixels,
with no horizontal overflow in 60 layout checks. Desktop and mobile screenshots
were also inspected. No unexpected browser errors appeared after reload.

Milestone 6A added isolated browser checks for keyboard-opened removal, initial
Keep focus, cancellation with no write, a simulated write failure with retry,
and Swedish confirmation of the same selected booking. Removing one future
booking updated the next activity, calendar markers, weekly count and available
time while preserving the private pile. A real same-origin lock test queued a
new booking before a removal and preserved that new booking. A changed target
in another tab closed the stale confirmation without removing the replacement.
The final removal left a zero-count, empty plan that survived reload; removing
an earlier plan did not offer expired times. The Cairns home had no list or
removal controls. Lists and confirmations passed 12 layout checks across both
locales at 320, 375 and 1280 pixels, and the rendered design was inspected.
The full automated suite now has 58 passing cases.

## Follow-up — 2026-12-16

This tracker stops at the 2026-12-08 reliability and localisation passes. Since
then:

- **Explicit draft checkpoints** (commit `6eb21eb`) keep unfinished writing across
  visits only when deliberately saved; they live in `acta-diurna.draft.v1`,
  separate from the pile, and later edits are not kept automatically.
- **Recoverable writing backups** (commit `9793413`) add a versioned JSON
  download of the pile and kept checkpoint, and a previewed, per-part,
  additive restore that never replaces existing records.
- The automated suite has grown from the 58 cases named above to 96
  (`node --test tests/reliability.test.mjs`), now also covering language
  switching, single-booking removal, draft checkpoints and writing backups.
- Boundary facts seen in the 2026-12-16 walk: `localStorage` is per origin
  (`localhost:8000` and `127.0.0.1:8000` are separate), only same-origin tabs
  share storage and receive `storage` events, and the language control never
  translates excerpts or personal words.

The numbered entries above are left as written. A current snapshot is in
[state-2026-12-16.md](./state-2026-12-16.md).
