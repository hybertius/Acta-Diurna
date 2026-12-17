# Screen Contracts

## Home — Dagen

- **Purpose:** Offer one attributed excerpt, with writing, the private pile,
  planning and archive paths nearby. Reading alone can complete a visit.
- **Entry:** Initial page load or the shared home navigation.
- **Actions:** Browse another excerpt, keep it privately, or choose another path.
- **States:** Excerpt available; already kept; storage warning. No weekly total,
  submission requirement or catch-up queue appears on this surface.

## Planner — Planera

- **Purpose:** Show the current week, explain planned-day markers, and surface
  the next scheduled activity and factual weekly summary.
- **Entry:** Planning navigation or a successful booking.
- **Actions:** Open available times; review saved plans; request, cancel or
  confirm removal of one booking.
- **States:** Empty plan; upcoming plans; earlier plans; removal confirmation;
  storage unavailable or write failure. Filled pebble markers indicate days
  with a planned activity.
- **Saved plans:** Upcoming times appear first, earliest-first. Earlier plans
  follow, newest-first, without implying completion. Full dates include the year.
- **Removal:** Confirmation identifies the activity, date and time and initially
  focuses Keep. Cancelling returns focus to that booking's Remove button.
  Successful removal focuses the saved-plan heading and updates the list, next
  activity, calendar and weekly count. The final removal leaves an explicit empty
  state; expired sample times are never offered again.
- **Concurrency:** A locked fresh read protects unrelated plans. If the target
  changed, nothing is removed and confirmation closes for fresh review. If it
  is already missing, no write occurs. Save failure keeps the confirmation for
  retry; an unreadable storage refresh hides stale controls until recovery.
- **Navigation:** Leaving Planning cancels an unconfirmed removal. Changing
  interface language preserves its target. This list stays out of the home.

Earlier planner documents called this screen Home; it is no longer the app's
entrance.

## Available times

- **Purpose:** Let the user choose a sample time slot.
- **Entry:** The user chooses to view available times from Planera.
- **Actions:** Select one slot and confirm.
- **States:** No selection; selected slot; no sample slots remaining.
- **Rules:** Confirmation is disabled until one available slot is selected.
  Up to five unbooked choices are shown from a rolling ten-slot future sample
  pool, including a still-valid selected slot. Dates appear in the choices and
  review. The pool refreshes as time passes, not by adding an unlimited slot
  after every booking. Expired or newly booked selections return to the time
  choices with an explanation. A confirmed reset clears an unchanged plan;
  if another tab changed it, nothing is removed and a warning asks for review.

## Choose activity

- **Purpose:** Recommend activities that fit the selected time and let the user
  choose one.
- **Entry:** The user confirms an available time.
- **Actions:** Select one activity and continue to confirmation.
- **States:** Recommended activity identified; selected activity; optional
  booking energy selected; saved location and equipment preferences edited.
- **Rules:** Choices remain grouped by category. The recommendation has a
  visible label. In Milestone 3C, only the top recommendation explains time,
  energy, location, and equipment as match, mismatch, or not compared; an
  unknown factor is never presented as a mismatch, and the explanations do not
  themselves change ranking. In Milestone 3D, match-only bonuses are added to
  the existing duration score: energy +2, location +1, and equipment +1.
  Mismatch and unknown add nothing; no scores are displayed. Separately from
  scoring, equipment-dependent activities are eligible for recommendation only
  when the required equipment is explicitly marked available. Otherwise, they
  remain visible and selectable as alternatives without the recommendation
  label. Activities remain grouped by category and are sorted by rank within
  each group. Only the top-ranked eligible activity receives the recommendation
  label and explanations; alternatives remain visible and lightweight. Every
  activity has a short, descriptive line. The selected state must not rely on
  colour alone. The optional energy check-in applies only to the current
  booking flow and is not persisted. Location and equipment preferences are
  saved locally and can be edited here on a later booking.

## Confirm activity

- **Purpose:** Review the chosen activity and time before saving.
- **Entry:** The user selects an activity.
- **Actions:** Confirm the booking; return to Planera only after it is saved.
- **States:** Confirmation; storage error.
- **Rules:** A storage failure must be visible and must not be presented as a
  successful booking.

## Persistence

- Confirmed bookings and private stones use their existing `localStorage` keys.
- Writes re-read validated data under a same-origin Web Lock, so current app
  tabs do not overwrite each other's unrelated additions or removals.
- Unreadable collections are not replaced, failed note saves keep the draft,
  and an unavailable lock produces a warning rather than an unsafe save.
- Other tabs refresh through storage events and on return. Refresh preserves
  an active draft editor, and unchanged state does not cause a redraw.
- A booking's availability and start time are rechecked inside the save lock.
- On reload, Planera reads the plan and displays the next upcoming activity.
- These are local sample times; there is no real calendar connection.

## Milestone 4A weekly awareness

- The domain can summarize bookings as `{ activitiesThisWeek, label }` for the
  current local Monday-Sunday week.
- Bookings from earlier or later weeks do not contribute to the count.
- Count ranges map to `Open Horizon` (0), `Light Activity` (1-2),
  `Steady Activity` (3-4), `High Activity` (5-6), and `Full Week` (7+).
- These labels describe planning volume only. They are not targets, intensity
  ratings, daily-coverage claims, stopping points, or booking restrictions;
  counts above seven remain valid.
- Milestone 4A exposes the domain facts only. Milestone 4B owns guidance, 4C owns
  presentation, and 4D integrated them on the former Home, now Planera.

## Keyboard focus

- Moving to another screen places focus on that screen's heading, including
  Planera after a successful booking.
- Re-rendering a selected time or activity keeps focus on the selected card.

## Milestone 5 in-flow back navigation (implemented)

- A back-arrow button appears in the upper-left corner of available-times,
  choose-activity, and confirmation screens.
- Back returns one step: available times to Planera, activity selection to
  available times, and confirmation to activity selection.
- Valid in-progress choices are preserved. Changing a time clears a selected
  activity that no longer applies.
- Going back does not save or modify scheduled activities.
- Each button's accessible name identifies its destination. Focus returns to a
  preserved selection when possible, otherwise to the destination heading.

## Follow-up — 2026-12-16

The contracts above cover the screens this file was written for and were last
touched for Milestone 6A. The **My pile**, **Write** and **Paths** screens, the
header language choice, explicit draft checkpoints and writing backups came
later and have no separate contracts here; their current behaviour is recorded
in the README and in [state-2026-12-16.md](./state-2026-12-16.md).

Two storage keys sit beside the Persistence section above:
`acta-diurna.draft.v1` for an explicitly kept checkpoint (same locked
read-modify-write pattern) and `acta-diurna.locale.v1` for the chosen
interface language (last-write-wins).

## Follow-up — 2026-12-17

A draft contract for the campfire — the meeting place the flow sketch keeps
returning to — now lives in [campfire-draft.md](./campfire-draft.md). It is a
draft, not implemented: the room's name stays open, the act is settled as
"Leave a log", the three questions above the box are suggestions only, and the
visibility window is a knob with a one-week default. Implemented the same day
as route `#fire` under the settled name **Tender Campfire** (tagline *Thing by
fire*); the draft now describes the built surface.
