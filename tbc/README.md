# TBC Study

Study game for The Blue Chips. Phone first, works offline, no right-click anywhere.

**Your study material never goes in this repo.** Decks and progress live in the browser
(localStorage). Only the generic demo deck (`src/demo.js`) ships with the site. Move decks
between devices with Decks → Back up everything / Restore backup.

## Modes
- **Flashcards**: flip (tap / Space), swipe right = know, left = still learning.
- **Learn**: adaptive rounds of 7. Each card goes multiple choice → typed recall; misses come back
  a few questions later. Spaced repetition (boxes 0-5, waits 10 min → 16 days).
- **Test**: mock exam, chosen count / types / time limit, no answers until the end, then score,
  grade, per-topic table and a review list. "Learn my misses" afterwards.
- **Match**: tap two tiles (or drag one onto its partner), +1 s per wrong pair, best time.
- **Speed Round**: 60 s, +1.5 s per right answer, −3 s per miss, ×4 combo.
- **Pitch Q&A**: judge-style questions answered out loud on a timer, then self-check; also
  "where is it in the model" cell drills.
- **Party**: Quiz Clash (everyone answers, speed points, Underdog ×1.5 catch-up) and Hot Seat
  (Pop Off style, hearts, catch-up seconds). Bots at 4 levels, pass-and-play, online rooms
  (shared/netkit.js; the host's device holds the deck), watch-bots when no humans.

## Importing (src/deck.js `parseDeck`)
JSON in the prompt's format (several pasted "continue" chunks and a cut-off last card are fine),
Markdown study notes (tables become number cards with their source cell plus "where in the
model" cards; `**Q12 (Topic). Question?**` blocks; `- **Term:** definition` glossaries;
`**Slide 5: Title.**` summaries), `Q:`/`A:` lines, `term - definition` lines, Quizlet's
tab-separated export, CSV with a header row, and TBC Study backups. The prompt players give
another chat is in `src/prompt.js`.

Card types: term, mc, num, calc, tf, blank, order, qa. Multiple-choice options are made up when a
card has none (numbers near the answer, other answers of the same kind and topic).

## Answer checking (src/grade.js)
Numbers: units, commas, k/M/bn, %, bps, 0.12 vs 12%, rounding to fewer decimals, per-card
tolerance. Text: typos (shared/answermatch.js distance), finance abbreviations both ways
(NPV, IRR, AISC, WACC...), word order. "Close" answers are shown as Almost and still count wrong;
"I was right" overrides.

## Tests
`node tbc/tests/deck.mjs` (formats, grading, a 3,000-card synthetic deck).
`window.__tbc` exposes the screens for Playwright.
