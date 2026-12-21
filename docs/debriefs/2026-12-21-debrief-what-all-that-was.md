# Debrief — what all that was

*2026-12-21, by Qoder, after the copy's drift and gone-source work reached the live app. A retelling for the
record, not a changelog.*

## It started as a React question

React-Acting's row eleven found a stale number: the compiled build rendered an old value because its guard was
keyed on an identity that had not moved. Row twelve asked whether that fault line is really about React at all,
and took the question to the one app here with no framework, no build step and no memoization: Acta Diurna.

## What Acta showed

Keeping a quotation writes `text: landing.text` beside `sourceId: landing.id` — a copy and a pointer to the
living page — then renders the copy under attribution read from the live landing. Two facts, one id, nothing
between them.

- Rewrite the page's wording → both screens keep working and disagree silently. Drift is invisible.
- Rename the page's id → the whole pile blanks behind "Your pile could not be read." Disappearance is fatal —
  loud, and it protected the stored bytes.
- The finding inside the finding: the stamp was always there. A saved stone's text is written once at keep time
  and never rewritten. Nothing needed to be added to the data; something had to look.

## What we did about it

- The drift note (`cc35652`, five lines from `src/scripts/app.js:1041`, `pile.changed` in both languages): "The
  page has changed since you kept this. Your stone keeps the words it had." No new field; backup version stays 3.
- The copy, `Acta-Diurnas`, got its own repository, its own `acta-diurnas.` storage prefix and its own publish
  run. Separation in the browser, portability in the file. The same pass learned that GitHub registers a
  workflow only on a push that touches `.github/workflows`.
- The port to live: `8e92859`; the stale README retired wholesale rather than layered on; AGENTS notes,
  including Captain C.'s clause that parity and coverage are not completeness.
- The per-stone degradation: one vanished page no longer empties the pile. The attribution at `:1043` was
  guarded first — the blank-everything read had been what kept that line from crashing — then a saved stone
  became valid by its shape, and the orphan got its own note at `:1045`: "The page this came from is no longer
  in the archive. Your stone keeps the words it had." New suite `tests/goneSource.test.mjs`, seven cases;
  suites at 87, 6 and 7; live pushed as `4dc8a83`, deployed by the publish run of that day, verified at HTTP
  level only; dated corrections added in the copy and in React-Acting's row twelve.

The friction was part of it too: the edit guard that asked for a word before live could be touched, the push
guard catching a bare handle in an unpushed commit and the chain replayed to satisfy it, corrections kept as
their own commits rather than smoothed over.

## What Acta is now

The same quiet front door it was; nothing about the encounter changed. What is new is that it tells the truth
about a kept stone and its living source: it can notice a page changed, notice a page is gone, and never
rewrite what was kept. In the wider work it is also the place where the fault line was shown to be
framework-blind — the same "something has to look" in a page with no compiler at all. And it is two published
instances of one behaviour, apart only by storage namespace and address.
