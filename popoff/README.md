# Pop Off

Original word party game for 2 to 10 players: pass-and-play on one device, online across
devices (shared/netkit.js), and CPU players. Same genre as hot-potato category games, built
to fix what makes them frustrating.

**The idea:** one topic at a time ("Countries in Asia", "Pixar movies", "Things in a kitchen").
Take turns naming something that fits; every answer counts once per topic. The seconds on the
balloon are your time. Answer and it flies to the next player; run out and it pops: you lose a
heart and a new topic starts with you. Last one floating wins.

## What it does differently
- **The timer is visible and predictable.** No hidden fuse. Every turn shows its seconds on the
  balloon. Turns get shorter in whole-second steps after each lap (every 3 answers in big groups),
  and the top-right box always says how many answers until the next step. A "Faster!" banner
  announces each step.
- **New topics are unmissable:** a full-screen topic card with who starts and the turn length,
  a short countdown during which nobody can type, and the header changes colour.
- **You can only type on your turn.** Keystrokes off-turn are blocked with a message saying whose
  turn it is (the phone keyboard stays up, so your turn starts instantly).
- **Everything stays on screen while typing on a phone.** The app is sized to the visible area
  above the keyboard and squeezes into a compact layout (topic, players, timer, answers, box).
- **Whose turn is obvious:** the active player's colour floods the balloon, banner and answer box,
  their seat is raised with an arrow, the next player is tagged NEXT, and online you watch their
  letters appear live.
- **Typos are fixed, junk is not** (shared/answermatch.js, also used by the trivia game): exact
  and alias matches first, then a small edit budget that grows with word length, first letter
  must be right, short words only allow slip-shaped edits (neighbouring key, missing/extra/swapped
  letter), and if two answers are equally close nothing is accepted ("Iran or Iraq?").
- **Quick-fire topics:** the topic switches every 2 correct answers (short topic card), so nobody is
  stuck grinding one list.
- **Rare answers buy time:** less obvious answers bank +1 / +2 / +3 s for your next turn (max +4 s),
  shown as a badge by your name and on the balloon.
- **Hot potato rounds (sometimes, can be switched off):** after a pop, about one prompt in four (never
  two close together) is a hot potato: one big prompt stays up until someone pops and the turn time
  halves with every answer (12, 6, 3, 2 s). It starts with a random player other than the one who just
  popped, so it never piles onto whoever is losing. No bonus seconds in it; banked ones wait.
- **Pick your topics:** 🎲 Everything, or tap a topic group to play only that (Sports only, Food only),
  then tap more to add them. Each chip shows how many prompts it has.
- **Teams:** Red vs Blue (4, 6, 8 or 10 players): seats alternate teams, team hearts are shared.
- **Challenge (new every two weeks):** the same 5 prompts for everyone, 30 s each, rare answers score 1/2/3/5. One try per challenge; share the result code and paste a friend's to compare side by side (`src/daily.js`; it was daily until Dec 19).
- **Recap:** results list every prompt played, what was said, and the full answer list on tap.
- **Catch-up:** whoever pops starts the next topic (easiest turn), +2 s per turn on your last heart.

## Files
- `src/data.js` 130+ topics in 8 groups (plus "starting with B" twists), including "Things that…" prompts; lists run from most to least famous, which sets rarity
- `src/extras.js` hand-written nicknames, short forms and missing answers per topic; `src/wordmore.js` (from `tools/wordmore.py`) every other real word that fits a Wordplay topic. Both are accepted when typed and never suggested (`topic.more`). `game.js` also accepts an answer spelled the way a listed one sounds. `tests/accept.mjs` is the check: add the case there when a player reports a refused answer.
- `src/wordtopics.js` generated Wordplay topics (rhymes, hidden words, endings) from `tools/wordtopics.py` (wordfreq + CMU dict + a dictionary filter + blocklist); topics are drawn group by group
- `src/game.js` rules, pure and deterministic; the host runs it online
- `src/cpu.js` CPU players (Easy / Normal / Hard): knowledge per topic, thinking time, live typing, fumbles
- `src/main.js` menus, play screen, pass-and-play, online lobby, results
- `src/net.js` PeerJS rooms via `shared/netkit.js`
- `tests/sim.mjs` headless CPU matches (no stalls, match length); `tests/match.mjs` typo-tolerance cases
