# First general planner — preserved 2026-12-20

The first general planner, kept before adding reusable saved activities. Sloth described this version as homey; the snapshot keeps that particular form available for preservation and inspiration.

The application source and assets were copied before the saved-activity changes. The README, linked Markdown notes, tests and packaging inputs are here too. Generated output, Git metadata and private browser data are not included.

## Run this version

From this directory:

```sh
python -m http.server 8013 --bind 127.0.0.1
```

Open `http://127.0.0.1:8013/src/`. Use a different port from the active app to keep browser data separate. No installation or build is required.

```sh
node --test tests/reliability.test.mjs
```

The copied README's training-snapshot link and the test's training-fixture path were adjusted to the sibling directory. No application logic was changed. The nested `.github/` workflow is a historical test input, not an active deployment workflow.

## Code to return to

- [General form](src/scripts/app.js#L1005): title, date, optional time and notes, with one explicit save.
- [Plan validation](src/scripts/app.js#L167): stable identities independent of date/time, allowing untimed and overlapping plans.
- [Legacy conversion](src/scripts/app.js#L188) and [locked migration](src/scripts/app.js#L221): preserve existing training bookings while keeping original storage untouched.
- [Version 2 backup](src/scripts/app.js#L350), [parser](src/scripts/app.js#L367) and [separate plan restoration](src/scripts/app.js#L504): saved plans travel alongside writing without overwriting different existing records.
- [Week and date helpers](src/scripts/domain.js), [weekly summary](src/scripts/weekly-summary.js) and [form styles](src/styles/screens.css): a factual count and the forest-and-paper interface.
- [Reliability tests](tests/reliability.test.mjs): the first general version passed 67 checks before this copy was made.

The earlier [training planner](../2026-12-19-training-planner/PRESERVATION.md) preserves the sample-time, equipment and recommendation flow in its working context. Its notes link both versions, rather than referring to code that disappeared.

## Why the active app changes next

A free-text plan solves general scheduling, but repeating the same activity still means typing its name and usual notes again. The active app adds a small saved-activities list: keep an activity without scheduling it, use it to fill the name and notes, and leave date/time independent. Existing plans remain copies of their own words, not live links to a template.

This version's backup is `acta-diurna-backup` version 2. The active extension uses version 3 for saved activities and continues to accept this version and earlier writing-only backups. The [current exploration record](../../docs/exploration-2026-12-19.md) keeps the later decisions beside the earlier discussion.

This snapshot is not included in the app's static package. Nothing was committed, pushed or deployed by creating it.
