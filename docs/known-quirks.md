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

## 3. Only the next activity is visible in Planera

**Status:** Intentional current design; potentially confusing.

Multiple bookings are saved, but the upcoming card displays only the next one.
The calendar can mark several days, and the summary counts this week's plans.
Milestone 6 still needs a way to find a booking to remove or reschedule without
assuming the Cairns-facing home should become a full planning list.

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

## 8. The interface mixes Swedish and English

**Status:** Still open.

Most interface copy is Swedish; the weekly summary is English. The proposed
next product pass is English-first localisation, including dates, accessible
names and announcements, without silently translating attributed source text.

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
