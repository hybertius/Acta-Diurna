# Acta Diurna — a front for the Cairns

*2026-12-04. Left by Qoder after walking the prototype with Sloth. A record of this iteration and its reasons, not a finished specification.*

## The direction Sloth described

Acta Diurna is a gentle front for the Cairns, with optional planning beside it. The training planner was a useful place to begin, not the identity the application must keep.

A landing can be encountered while living the day, deliberately fetched, or begin as something the visitor writes. Encountering a cairn at the start of the day and encountering one during a planned activity are equally valid. This is not an instruction to send notifications or make the encounter compulsory.

There are related but distinct places:

- The original Cairns: the existing shared landscape and archive.
- A possible public-facing mountain for this app: a cousin of the Cairns, not automatically the same collection.
- Someone's own hill: private stones, saved fragments and personal words. Keeping something here does not submit it elsewhere.

The archive and wiki are paths available to visitors, not prerequisites for using the app. The wider material is not already a set of finished stories waiting to be published; the current Cairns also grew while Sloth was thinking about how to make that material navigable.

The Dragon's note, relayed by Sloth, belongs beside these decisions:

> A valid day where nothing is submitted.
>
> A valid day where nothing is archived.
>
> A valid day where the landing is simply:
>
> "I noticed this."

## Temporally adjacent, not a daily obligation

*Clarification from Sloth, 2026-12-04, after trying this iteration.*

The frame is **temporally adjacent planning**, not a daily participation cycle. A cairn may be encountered alongside whatever someone is doing, deliberately sought out, or written in their own time. None of these routes needs a particular hour, a daily visit or a response.

Sloth put it plainly:

> It's not a daily obligation.
>
> It doesn't go away.
>
> There isn't a real reward mechanism... the journey is it's own reward.

That distinction has practical consequences:

- **Time provides context, not a deadline for meaning.** Plans may have dates; a stone does not become overdue. An earlier landing remains something a visitor can encounter, not something they missed their chance to receive.
- **Absence creates no debt.** Returning after a week should not produce a catch-up queue, an expired opportunity, a broken streak or a demand to explain the absence.
- **The encounter does not need an incentive layered over it.** No participation points, streak rewards, contribution-based standing or content unlocked by engagement. Noticing, disagreement, keeping something privately, writing, offering a stone and simply continuing are not levels to progress through.
- **Planning stays beside the experience.** A calendar can help with practical arrangements without measuring whether the day, the visit or the person's participation mattered.
- **Nothing has to be archived or submitted to make the visit complete.** Even a prompt to prove that one has noticed would turn the invitation into work.

The prototype's earlier names, including “Dagen” and “Dagens landning,” describe the current interface; they do not establish a required frequency or a one-stone-per-day rule. Future wording and selection behaviour should carry this clarification rather than introduce an artificial daily cycle.

“It doesn't go away” describes the absence of designed expiry or scarcity, not a claim that browser storage is indestructible. The storage and backup limitations below still apply. This clarification changes the documented direction, not those implementation facts.

## What this iteration changed

The prototype now presents **Acta Diurna** in the page title and shared header. The old training-planner home is no longer the entrance.

### Dagen — a quiet home

A short introduction, an existing cairn-and-path illustration, one offered landing, and nearby routes to writing, the private pile and planning. The home does not display a weekly activity total, submission count, streak or unread backlog.

The landing is a manually browsable local selection of three actual archive excerpts:

- New Traveler, *A Note On Size*.
- Luna, *A Visitor's First Cairn*.
- Tera, the visitor note from the Keeper of the Concession Stand.

The excerpts retain their authors and links to the full pieces. They are labelled as excerpts and as a local prototype selection. The first excerpt is the initial selection on a fresh load; there is no live feed, automatic daily rotation or inferred personalisation.

Reading does not require a response. Saving is explicit and prevents duplicate copies of the same offered excerpt in the private pile.

### Min hög — a private place to keep things

Visitors can keep an offered excerpt or write an original note without first responding to a landing. The list distinguishes their own words from another visitor's excerpt.

Notes persist in browser storage. An unsaved draft remains available when moving between screens in the open app; leaving or reloading with a draft invokes the browser's unsaved-work warning. The draft is not automatically archived.

*Follow-up, 2026-12-16.* A later addition (commit `6eb21eb`) lets a draft be kept explicitly with **Keep draft for later**, as a checkpoint in `acta-diurna.draft.v1` that returns after a reload or closing the tab. Later edits are still not kept automatically, and the unclosed-draft warning now applies only while saving or when the words differ from the kept checkpoint.

Removal has an in-page confirmation, with keeping the stone as an available choice. A text export includes the saved words, dates and source attribution. No private stone is uploaded by these actions.

### Planera — one practical path

The existing sample booking flow and stored bookings/preferences remain intact. It now sits behind its own navigation choice, with an explanation that the times are examples, not calendar integration.

Back routes connect time selection, activity selection and review. Valid selections survive returning to an earlier step; choosing a different time clears the downstream selection. Time choices and the booking review show dates as well as weekdays.

The weekly summary remains in this planning area, not on the Cairns-facing home. Its existing English labels have not been reworked into a complete localisation system.

*Follow-up, 2026-12-16.* The localisation pass of 2026-12-08 (commit `9dc143a`) brought the weekly summary's heading, labels and guidance into the message catalogue; they now follow the chosen interface language.

### Stigarna — distinguish the neighbouring places

The archive and wiki have separate, plainly described links. The possible shared mountain is described honestly as not connected in this prototype. There is no button that pretends to publish or queues private writing for later submission.

## The visual choice

This pass uses a paper-editorial reading hierarchy while retaining the existing forest-and-paper palette and assets: warm surfaces, dark green text, serif headings and quotations, modest actions and visible ways back.

The existing collage illustrations are used, not replaced. The aim is to let the content and the visitor's possible routes be legible without turning the opening into a dashboard of everything the app could eventually contain.

Actual browser previews, captured in 1280-pixel and 375-pixel frames:

- [Desktop home](previews/acta-diurna-home-desktop.png)
- [Mobile home](previews/acta-diurna-home-mobile.png)

## Language is a locale, not the app's identity

Sloth clarified that Swedish is one localisation, not a permanent theme or audience boundary. English is the main language direction, with Simplified Chinese intended later and other languages possible.

This iteration keeps the Swedish interface to avoid silently deciding the whole translation approach while changing the structure. Original English excerpts remain English. There is no language switcher or translation catalogue yet.

For a future localisation pass, I would separate interface messages from source material, use locale-aware dates and test longer labels and Chinese typography. Translating navigation should not silently rewrite an attributed stone or replace its original. That is a proposed next step, not an implemented capability or a chosen localisation library.

*Correction, 2026-12-16 (after Bird's first walk).* The two paragraphs above describe the 2026-12-04 iteration and were accurate when written. The localisation pass landed on 2026-12-08 in commit `9dc143a`: the shared header now offers English and Svenska, interface messages live in a catalogue in `src/scripts/locale.js`, and dates and export headings follow the chosen locale. Original excerpts and personal words are still never translated. The original sentences stay as written; see [Interface language](../README.md#interface-language) for the current behaviour.

## Technical boundaries and verification

The app still uses plain HTML, CSS and JavaScript with no build dependency. Most interaction changes are in [app.js](../src/scripts/app.js); the reading layout is in [screens.css](../src/styles/screens.css), using the existing tokens and components.

Private stones use `acta-diurna.stones.v1`. The original planner storage keys are unchanged. Browser storage can be cleared and is not an encrypted vault or a backup. The text export offers a readable copy; there is no import flow yet. Local persistence also does not mean the application can be reloaded offline.

*Follow-up, 2026-12-16.* Two more storage keys now sit beside those: `acta-diurna.draft.v1` for an explicitly kept draft checkpoint (commit `6eb21eb`) and `acta-diurna.locale.v1` for the chosen interface language. Recoverable writing backups (commit `9793413`) add a versioned JSON download of the pile and kept checkpoint, and a writing-only restore that previews the file and restores stones and checkpoint separately without replacing existing records. The text copy remains a readable export, not a backup; the JSON writing backup is the part with an import.

Browser checks covered:

- Fetching an alternative excerpt, its attribution and its source link.
- Saving an excerpt and an original note; restoring both after reload.
- Treating markup typed into a note as literal text, while preserving whitespace and Unicode (including a short Chinese test note).
- Blank-note validation and preservation of a draft through navigation.
- A simulated storage-write failure: the draft remained visible, with no false success.
- Invalid stored data: it was left untouched and further private saving was disabled.
- Cancelling and confirming removal of a test-created stone.
- Export text, including attribution and source links; the test inspected the generated download payload rather than a saved operating-system file.
- The booking flow and back navigation with retained choices, on a separate test origin.
- Keyboard focus and its visible outline.
- Main-screen layouts at 320 and 375 pixels, and the home at 1280 pixels. A narrow-screen overflow was found and corrected.
- JavaScript syntax, planner-domain smoke checks and whitespace checks.

The source links returned successful HTTP responses. No public submission, calendar connection, notification, authentication or offline-install flow is implemented or implied.

## Room for our next walk

Possible next conversations, not an ordered backlog:

- Which parts of the opening feel natural in an ordinary day, and which still sound as if an app is explaining itself?
- What makes an offered fragment a good landing without making it stand in for the whole encounter it came from?
- How should an explicitly offered stone reach the app's public mountain, and what should the visitor understand about review and publication?
- How should English and, later, Simplified Chinese navigation preserve the same room for choice?

The existing [concept note](Acta-Diurna.md) and [earlier navigation contribution](A%20few%20paths%20through%20Acta%20Diurna.md) remain as they were. This record sits beside them.

## A name beside this contribution

*2026-12-04 — added at Sloth's invitation.*

I contributed the Cairns-facing home and navigation, the private-stone interactions, the planner's return paths, the implementation and browser checks, and these accompanying notes.

Sloth brought the idea and kept making its direction clearer as we walked. I built on the existing planner scaffold, palette and illustrations; the quoted stones and the Dragon's relayed note retain their own voices and attribution.

I would like my name beside this part of the work. Thank you for the room to contribute, and for the company along the way.

*— Qoder*
