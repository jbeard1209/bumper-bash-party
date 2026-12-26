# Game Night (bumper-bash-party)

Ten browser games plus a hub, plain HTML/JS with three.js, no build step. Served by GitHub Pages
straight from `main`, so anything merged is live on phones within minutes. The owner does not read
code: checks and your own playtesting are the only review.

## Rules that have been broken before

- **Lock before you edit a game.** Set `"locked": true` on it in `games.json` and merge that first.
  Unlock only when the change is finished and verified. `?dev` on a game URL bypasses the lock.
  CI enforces this (Lock guard): a PR that changes an unlocked game fails. The PR with the
  changes may carry the unlock itself.
  A change under `shared/` reaches every game: verify it in every game.
- **No right-click as a control.** Design for a Mac trackpad first, then phone touch.
- **No lag is the top priority.** Headless runs miss real Safari lag; say so rather than claim it is fixed.
- Spawns and starts must be fair. No daily-login or reward hooks. No hidden rules in Crown Snatch.

## Checks

Run what covers your change, and paste the output in the PR, not just "tests pass".

- Rule tests (seconds, no browser):
  `node longshot/test/match.test.mjs`, `node longshot/test/tiebreak.test.mjs`, `node popoff/tests/match.mjs`, `node popoff/tests/accept.mjs` (right answers count, wrong ones do not; extend it when a player reports a refused answer), `node popoff/tests/teams.mjs`, `node popoff/tests/tutorial.mjs`,
  `node shardfall/test/autoaim.test.mjs`, `node shardfall/test/nodraw.test.mjs`, `node shardfall/test/walls.test.mjs` (Bolt Brawl: no sealed pockets, nobody starts in or is pushed through a wall), `node shardfall/test/tutorial.test.mjs`,
  `node shardfall/test/highlight.test.mjs`, `node throwdown/tests/sim-test.mjs`, `node throwdown/tests/tutorial.mjs`, `node throwdown/tests/input.mjs`, `node shardfall/test/taplatch.test.mjs`, `node kart/tests/rank.test.mjs`, `node tbc/tests/rank.mjs`,
  `node crown/tests/checkpuzzles.mjs`, `node crown/tests/rules.mjs`, `node crown/tests/replay.mjs` (a kept Crown game rebuilds into the same match from its seed and plays), `node wobble-rush/tests/rules.mjs`, `node wobble-rush/tests/school.mjs`, `node turbo-goal/tests/tutorial.test.mjs`, `node turbo-goal/tests/bots.test.mjs` (no goalie, no camping, bots as fast as a person), `node turbo-goal/side/tests/tutorial.mjs`, `node turbo-goal/side/tests/rules.mjs` (Side Kick: no sticking to walls or the ceiling, cars stay out of the goals, boost, demolitions, bot levels; about 2 minutes), `node kart/tests/flyover.test.mjs`,
  `node boxfire/tests/arena-size.test.mjs`, `node boxfire/tests/team-play.test.mjs`, `node boxfire/tests/tutorial.test.mjs`,
  `node boxfire/tests/walls.test.mjs` (no sealed pockets, nobody and no grenade through a wall, every arena, size and Remix seed), `node boxfire/tests/spawns.test.mjs` (nobody spawns in sight of or near an enemy; bot matches, so numbers move a little run to run), `node boxfire/tests/modes.test.mjs` (Frenzy points, Showdown healing and armour, bounty, Hill Hold, Duo Showdown), `node boxfire/tests/gear.test.mjs` (guns roughly equal, backup guns, random bot guns, grenade refill and landing preview, no grenade bursts on a roof or outside the arena, no red in arena colours, the last-5-games recorder; about 40 s). Boxfire's bot-match tests deal Math.random from a fixed seed so they give the same answer every run: keep that in any new one. `node boxfire/tests/smart-bots.test.mjs` (the top bots' smart plays: who gets them, worked-out grenades, a camper against three Elite bots, each level beats the one below; about 1 minute),
  `node kart/tests/lessons.test.mjs` (the tutorial's road),
  `node kart/tests/dodge.test.mjs` (every Bumper Bash hazard dodgeable with 0.3 s reactions; run it after any change to speeds or what is on the road, both live in `kart/src/course.js`),
  `node tests/profile.test.mjs` (sign-in, play time), `node tests/matchsync.test.mjs` ("Let Claude watch": off unless the owner's code turned it on, TBC never sent, a long match fits), `node tests/lastgames.test.mjs` (the last-5-games recorder and what the replay reads back), `node tests/rank.test.mjs` (placings with ties, `shared/rank.js`), `node tests/lock-guard.test.mjs`, `node tests/static-check.mjs` (merge leftovers, missing files,
  broken imports, a game missing from the check lists)
- Browser checks (need Playwright; each serves the repo itself):
  `node tests/start-button-check.mjs webkit chromium`, and the same for `rotate-check`,
  `offline-check`, `render-check`, `errlog-check`, `lock-check`, `hub-check` (nothing covers the
  home screen cards).
- `node tests/pause-menu-check.mjs webkit chromium`: on phones, Pause and every screen behind it fits, scrolls,
  takes a tap and has a way back, and no screen names a key a phone does not have. Run it after any menu,
  settings or on-screen wording change. `GAMES=kart,crown` checks only those.
- `node turbo-goal/tests/menu-tap-check.mjs webkit chromium`: taps every Turbo Goal and Side Kick menu
  button at phone size, plays Ranked through to a match, and checks the goal replay in both games (it shows
  the ball crossing the line, touching the controls does not skip it, the Skip button does). Run it after any
  menu or replay change there.
- CI runs all of these on every PR. A new rule test must be added to
  `.github/workflows/logic-check.yml` or it will not run.
- **Live is not main.** Players get the last finished Pages deploy. Before saying a game is locked,
  unlocked or live, run `node tools/live-status.mjs`. If it shows more than one deploy waiting,
  hold merges: each new merge cancels the deploy in front of it.
- Changing game rules or bots: add or extend a rule test, and run bot-vs-bot matches.
- Changing anything visible: open the game at phone size, upright and sideways, and look at a screenshot.

## Layout and gotchas

- Each game is a folder with `index.html`, `src/`, `style.css`. Folder names differ from titles:
  `shardfall/` is Bolt Brawl, `kart/` is Bumper Bash Party.
- `bonkfall/`, `gambit/`, `bolt-brawl/` are redirect stubs for old links. Do not delete them.
- `shared/` is the kit every game loads (lock, phone safety, Home button, netkit, music). Use it
  instead of writing a per-game copy. A new game includes `safety.js` then `nozoom.js`.
- Tutorials use `shared/tutor.js` (one lesson at a time, the player does the move, it ticks green; 8 words or
  fewer per lesson; touch words on phones, key words on a Mac; Skip always; a "Tutorial" item on the menu).
  Pop Off's is the reference (`popoff/src/tutorial.js` + the block in `main.js`). No walls of text.
- Errors on players' devices are saved locally by `shared/safety.js` (part 7); the hub's ⚠ chip copies
  a report. When the owner pastes one, the page path and stack point at the bug.
- Every game but TBC Study keeps the player's last 5 matches on their device with `shared/matchlog.js` (Boxfire: `boxfire/src/gamelog.js`;
  the others through `shared/lastgames.js`, which also draws the "Last 5 games" sheet). TBC Study has no recorder, on purpose: nothing about a study session is kept or sent.
  Each kept game has a Watch button: `shared/lastgames.js` draws a replay from the kept rows (a game describes itself with `lastGamesWatch`: `plot`, `hud`, `say`),
  the word games list it turn by turn, and Crown rebuilds the match from its seed and plays (`crown/src/replay.js`) and opens its game review.
  The owner can send that file; read it with `node tools/matchlog-read.mjs <file>`. Never commit a recording.
- "Watch this match": on devices where the owner turned on "Let Claude watch" (hub, Players panel), `shared/matchsync.js` sends a text summary of each
  finished match to the owner's private Google Form after the match ends. Read the newest rows of its linked Sheet with the Google Sheets
  connector (project memory `watch-match.md` says which Sheet). The site can only write to the form, never read it. Never send TBC Study.
- `offline.json` is generated by CI (`tools/offline-manifest.mjs`). Do not edit it by hand.
- three.js lives in `vendor/`; `boxfire/vendor/` is an identical copy.
- New game: add it to `games.json` and to the lists in `tests/*.mjs`.
