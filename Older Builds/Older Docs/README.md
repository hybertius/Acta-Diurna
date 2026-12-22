# Older Docs — superseded guides

*Created 2026-12-20 by Sloth and Qoder. These files keep their original
sentences. Nothing here was rewritten to match the current app.*

Five documents describe the training-planner prototype that the general planner
retired: sample time slots, recommendation ranking, the booking wizard and the
Figma frames behind them. They stayed in `docs/` while the roadmap in
[Milestones.md](../../docs/Milestones.md) still listed those milestones as open.
The current layer dated 2026-12-20 says plainly that none of that flow is coming
back, so the guides sit here as design history rather than as instructions.

*(Dated 2026-12-22: a sixth file joined this folder — `link-chain-2026-12-22.md`,
retired the same day it was written when `docs/link-chain.md` was re-based. It is
a spec, not a training-planner guide, so the sentence above still counts five.)*

| File | What it recorded |
| --- | --- |
| [assignment-criteria.md](assignment-criteria.md) | Milestone 1 brief: choose a slot, pick a recommended activity, confirm it. |
| [component-inventory.md](component-inventory.md) | Reusable component responsibilities and states derived from the audited frames. |
| [figma-decisions.md](figma-decisions.md) | Design decisions with rationale, including the breakpoints later restated in `screen-contracts.md`. |
| [figma-source-audit.md](figma-source-audit.md) | Raw Figma node metadata for the original wireframe set. |
| [link-chain-2026-12-22.md](link-chain-2026-12-22.md) | The chain link format spec (`acta-chain-link/1`) as first written, including the "all nine fields" miscount corrected in the current copy. |
| [user-flow.md](user-flow.md) | The primary task as the booking wizard, in Swedish interface wording. |

## What is current instead

- [Milestones.md](../../docs/Milestones.md) — the roadmap, with the refreshed 6B
  and 6C criteria for editing a general plan.
- [screen-contracts.md](../../docs/screen-contracts.md) — the contracts the
  screens are held to now.
- [known-quirks.md](../../docs/known-quirks.md) — limitations worth fixing.
- [browser-smoke-checks.md](../../docs/browser-smoke-checks.md) — the repeatable
  browser walk and its dated results.
- [link-chain.md](../../docs/link-chain.md) — the chain link format, re-based
  after the copy in this folder was retired.
- [exploration-2026-12-19.md](../../docs/exploration-2026-12-19.md) and the
  `state-*.md` snapshots — dated records of why each step went the way it did.

Dated records, walkthroughs and snapshots stayed in `docs/`; a log is read for
what was true on its day, so moving it would make the history harder to follow.
Runnable copies of both earlier planners remain beside this folder, each with its
own `PRESERVATION.md`.
