# Turbo Goal

An original rocket-car soccer game that runs in the browser. Boost, jump, flip and fly to smash a giant ball into the other team's goal.

**Play:** https://jbeard1209.github.io/bumper-bash-party/turbo-goal/

- 1v1 up to 5v5. Empty spots are filled with bots (Rookie, Pro, All-Star) that read the ball, take turns attacking and defending, jump, flip and fly.
- 2 players on one screen (split screen), or online with a 5-letter room code on any device.
- Modes: Classic, Seeker Ball, Moon Ball, Twin Balls, Gadget Ball (grab Power Hit, Magnet, Rocket and Shockwave pickups), Mayhem (a new twist after every goal).
- Arenas: Sunset Coliseum, Neon Nightbowl, Frostbite Rink (slippery), Greenfield Park (small), Titan Dome (big).
- Drive up the curved walls, powerslide, demolish opponents at top speed, watch goal replays.
- Catch-up: the team that is behind gets extra kickoff boost, boost that refills and harder hits (not in Ranked).
- Training packs: Striker, Air Time, Wall Play and Keeper, set shots on the Sunset Coliseum with your best score kept. R (or Back) retries a shot.
- Monthly twist: in its featured month (December 2026: 🚀 Endless Boost, every car has endless boost), about 1 local or online match in 5 plays with the twist; the intro says so. The schedule lives in `shared/twist.js`; the hub shows this month's twist.
- Ranked: you plus bot teammates against bots, 3-minute matches in a new format each time (1v1, 2v2, 3v3, sometimes a twist mode). Rank points and tiers from Bronze to Champion are shared code with Bolt Brawl (`shared/ladder.js`); the bots get sharper as you climb.

## Controls

| | Player 1 | Player 2 | Controller |
|---|---|---|---|
| Drive / tilt | W A S D | Arrow keys | RT / LT, left stick |
| Jump (twice = dash) | Space | . | A |
| Boost | Shift or left mouse | / or Right Shift | B |
| Powerslide / air roll | Ctrl or C | , | X |
| Roll | Q / E | K / L | LB / RB |
| Ball cam | F | M | Y |

Phones and tablets get an on-screen stick and buttons. Esc pauses, N mutes.

## Code

Plain JavaScript modules, no build step. Uses the shared three.js and PeerJS in `../vendor/`.

- `src/arena.js` arena shape as a distance field (lets cars drive on the curved walls)
- `src/physics.js` car and ball physics; `src/game.js` match rules, modes, catch-up, stats
- `src/bots.js` computer players; `src/render.js`, `src/arenaview.js`, `src/cars.js` graphics
- `src/main.js` menus, HUD, split screen, replays, online; `src/net.js` PeerJS rooms

The physics and bots import only three.js maths, so matches can be simulated in Node for balance testing.
