# Training planner — preserved 2026-12-19

A runnable copy of the prototype before general planning, kept for preservation and inspiration. Nothing here is a promise that a piece must be reused, or a judgment that it cannot be useful again.

The source checkpoint was `842f596e69032f50b42faed3bfc908592153368d`. Application source, assets, the original reliability tests and their packaging inputs were copied before the active source changed. The original README and its linked Markdown records are kept too. Generated output, dependencies, Git metadata and browser writing were not copied.

## Run this version

From this directory:

```sh
python -m http.server 8011 --bind 127.0.0.1
```

Open `http://127.0.0.1:8011/src/`. Use a different port from the current prototype: browser storage is shared by origin, not by folder. This is a source snapshot, not a copy of anyone's saved browser data.

The original checks also run from this directory:

```sh
node --test tests/reliability.test.mjs
```

No installation or build is required. The copied workflow under `.github/` is an inert historical input for the original tests, not an additional active deployment workflow.

## Decisions with code to look at

The general-code links below point to the [preserved first general planner](../2026-12-20-general-planner/PRESERVATION.md), not moving active line numbers. Both sides of each decision remain inspectable as the current app develops.

| Decision in the first general build | Preserved training code | Preserved general counterpart and reason |
| --- | --- | --- |
| Let a visitor write a plan at their own date and optional time | [Sample time definitions](src/scripts/domain.js#L90), [time-selection screen](src/scripts/app.js#L1150) | [General form](../2026-12-20-general-planner/src/scripts/app.js#L1005). The five-times-per-week sample pool was useful scaffolding, but it constrained ordinary planning. |
| Stop requiring a training activity or equipment context | [Activity catalogue](src/scripts/domain.js#L1), [context capture](src/scripts/app.js#L1183), [recommendations](src/scripts/domain.js#L253), [activity screen](src/scripts/app.js#L1408) | The general form accepts a visitor's own title and notes. Training can still be something planned without controlling every other entry. |
| Give plans identities separate from their date and time | [Original stored-booking validation](src/scripts/app.js#L521) | [General plan validation](../2026-12-20-general-planner/src/scripts/app.js#L167). Several plans can share a time, and a plan can have no time at all. |
| Carry existing bookings forward instead of starting empty | [Original booking load and save](src/scripts/app.js#L535) | [Conversion](../2026-12-20-general-planner/src/scripts/app.js#L188) and [locked migration](../2026-12-20-general-planner/src/scripts/app.js#L221). Stable migration IDs prevent duplicates; original training storage is left untouched. |
| Keep explicit saving and stale-removal protection | [Locked collection updates](src/scripts/app.js#L142), [booking removal](src/scripts/app.js#L1850) | [General plan saves](../2026-12-20-general-planner/src/scripts/app.js#L247). The useful protection is independent of the training domain. |
| Count plans without classifying how a week feels | [Original weekly facts and labels](src/scripts/domain.js#L116), [original renderer](src/scripts/weekly-summary.js#L1) | [General weekly count](../2026-12-20-general-planner/src/scripts/domain.js) and [simple summary](../2026-12-20-general-planner/src/scripts/weekly-summary.js). The current summary is a factual count, not a target or assessment. |
| Include saved plans in the recoverable JSON file | [Writing-only backup](src/scripts/app.js#L257), [original parser](src/scripts/app.js#L272) | [Current backup](../2026-12-20-general-planner/src/scripts/app.js#L350), [versioned parser](../2026-12-20-general-planner/src/scripts/app.js#L367), [separate plan restoration](../2026-12-20-general-planner/src/scripts/app.js#L504). Old writing backups remain readable; restoring one part does not imply success for another. |
| Keep the earlier tests available when replacing training-specific checks | [Original reliability suite](tests/reliability.test.mjs) | [Current reliability suite](../2026-12-20-general-planner/tests/reliability.test.mjs). The original suite passed both before source changes and from this preserved directory. |

The [original component styles](src/styles/components.css) and [screen styles](src/styles/screens.css) preserve the removed training controls in their working context, rather than as loose fragments. The current form continues the same forest-and-paper visual language.

## Data and publication boundaries

The current app uses `acta-diurna.plans.v1`. If that collection does not yet exist, it validates and copies the old `training-planner.scheduled-activities.v1` collection under locks. The new collection remains authoritative even when it is empty, so removing a migrated plan does not bring it back from the old copy.

Reload older active tabs when moving to the general planner. This snapshot can still read its original keys, but it is not a second writer into the new plan collection. A separate preview port keeps experiments here apart from current work.

The current static packaging allowlist publishes application files only. This directory and its notes are not included in that package. Keeping this source snapshot is not a deployment or an upload of browser data.
