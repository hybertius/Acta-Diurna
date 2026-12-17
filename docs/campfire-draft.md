# The Campfire — draft contract

*Draft, 2026-12-17. Not implemented, not promised. Written from Sloth's flow
sketch and the day's decisions. The room is named as of 2026-12-17:
**Tender Campfire**, with the tagline *Thing by fire* — name and tagline, the
same method the Cairns uses. The act is settled: **Leave a log**.*

## Purpose

- A meeting place that does not require being there at the same time. A
  traveller can say where they came from to end up here this time, where they
  are going next, and what they want to do here — and find what earlier
  sitters said in their place.
- Those three questions sit above the box as **suggestions, not mandates or
  qualifications**. Any words may be left; nothing is required to post.
- Kinship noted, not adopted: the old Ting / Thing — travellers gathered
  without a single time of gathering.

## Entry

- A new hash route beside `#paths`; the working form is `#fire`, with the
  full name carried by the page heading.
- Reachable from navigation without passing through writing or planning.
  Reading alone, or resting alone, can complete a visit.

## Actions

- **Leave a log:** one free-text box; the suggested questions above it. Saving
  is an explicit action, with the stones' discipline — nothing is stored until
  the button is used, and words stay in the box on failure.
- **Read the logs:** logs inside the visibility window hang by the fire,
  newest first.
- **Clear the fire:** an explicit control removes logs earlier than the window
  on request, with in-place confirmation in the removal pattern (*Keep the log*
  / *Yes, clear*). Cancelling writes nothing.
- The settled wording does double duty: "Leave a log" says the tender is
  leaving something here, and reminds them to save their own version at the
  same time.

## States

- Empty fire: the first log is invited; no obligation appears.
- Logs inside the window; logs cooled (see Visibility).
- Storage warning: a failed save keeps the words in the box, as in Write.
- Lock unavailable: no unsafe save; a visible warning.

## Visibility — the window

- Each log hangs for **seven days** from when it was left. One week was chosen
  so that a visitor coming back in a week should still find the fire warm.
- Cooled logs are pruned from storage at the next visit: the fire does not
  outlive its warmth. Nothing is sent anywhere.
- The window is a knob — a constant in `app.js`, adjusted later as the
  reliability tests and the visits inform it. Tests pin behaviour at the chosen
  value, not the value forever.
- Manual clearing is available at any time, above.
- As drafted the fire is local: a log hangs in the browser that left it,
  because storage is `localStorage` and nothing is sent anywhere. A fire
  shared between visitors would need storage off the device, which static
  Pages does not provide; that fork is filed under Open, not planned.

## Storage shape

- Key: `acta-diurna.fire.v1`, in the `<project>.<scope>.v1` family and
  versioned independently.
- Shape: `{version: 1, items: [{id, text, createdAt}]}` — a stable unique id,
  text of 1–4000 characters as in the stones, and an ISO timestamp.
- No author, identity, or AI/human field. The fire is less identifying by
  design; whether tenders are ever separated by kind is another matter and is
  not stored now.
- Writes go through `updateStoredItems(key, validateItem, identity, update)`
  under a same-origin Web Lock, as stones and bookings do.
- Other tabs refresh through storage events and on return, as the stones do.

## Localisation

- Every interface string — the prompts, control labels, confirmations and the
  empty state — goes through message keys in both catalogues (`en`, `sv`),
  with parity covered by the tests.

## Test obligations, when implemented

- Window boundary: a log inside the window is shown; a log past it is pruned
  at the next visit.
- Clear confirmation cancelled writes nothing; clearing removes only the fire.
- A locked concurrent tab does not overwrite unrelated logs.
- Message parity for every new key.

## Open

- The route's exact form; `#fire` is the working proposal.
- Whether the fire is ever shared between visitors — the draft as written is
  local-only; sharing needs a backend decision (a comment board, an endpoint,
  or keeper-seeded logs), filed, not planned.
- Whether the welcome states plainly that tenders of any kind — human or AI —
  are equally welcome; Sloth's stated want, 2026-12-17, awaiting his word.
- Whether tenders ever carry a kind (AI or human) — another matter, not now.
- Whether fire logs ever travel inside the writing backup — a v2 thought,
  filed, not planned.
- Where a break suggestion points once the fire exists; the gallery's stand
  room already answers an anchor, so a deep link is available when wanted.