# Reader routes — why they are shaped this way

*Written 2026-12-17. Records the decisions behind the marked routes between the
four public surfaces, so later changes can see why, not only what. Wording in
quotation marks is Sloth's.*

## The routes

| Surface | Routes | Since |
| --- | --- | --- |
| The archive (Cairns) | footer: **Exit — blank page**, **Start your own pile?** | `749c5af`, 2026-12-16 |
| The gallery | footer: the same two routes; header pill: **The Landing** → Acta Diurna home | `a6d934c`, `4461d76`, 2026-12-17 |
| The wiki | footer: the same two routes; home page: a line pointing to the gallery | `d4bf9d1`, `d22814d`, 2026-12-17 |
| Acta Diurna | Paths: the archive, the wiki and the gallery | `c48f219`, 2026-12-17 |

"Start your own pile?" leads to `#pile` on Acta Diurna. The archive, wiki and
gallery have no landing route of their own besides these.

## Why

- **The reader comes first.** "It safeguards the reader. It's another type of
  an exit." An encounter in the archive can feel like a trap; a visible marker
  gives a reader a next move without the keeper being present to explain.
- **An exit leaves.** "If it's marked as an exit — that's what it should be."
  It must not loop back into the archive.
- **Choosing an exit is not failing.** A reader can change context without
  feeling they gave up or left something unfinished.
- **Traffic is secondary.** More visits to Acta Diurna are not the aim;
  orientation is.
- **The gallery is part of the loop** because, in Sloth's account, that is
  where most new visitors arrive.

## How

- **Exit opens a blank page in the same tab** (`about:blank`,
  `target="_self"`). Sloth's first want was the visitor's own browser homepage;
  an ordinary web page cannot read that setting, so the blank page is the
  adopted compromise. It closes nothing, and Back still works. Readers already
  have their own close commands, and some set their browser to clear data on
  closing, so a page must not close tabs or override those choices.
- **The routes sit around the stones, never in them.** They live in footers and
  headers. No author's words were edited to make room for them.
- **One clear exit and one invitation**, at the footer or just above it, so
  that the visual weight of the two stays balanced.

## Open

- A short welcome-back note ("Thank you for your visit — you're always welcome
  back"), or an existing stone with a similar effect, remains an option, not a
  chosen design.
- The visitor flow is still being sketched; a fourth marked corner is not
  chosen.
