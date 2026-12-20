# Wobble Rush

A colorful 3D obstacle-course party game for 1 to 10 players: squishy gumdrop "Wobblers" run, jump and dive through rotating rounds until one grabs the crown.

**Play:** https://jbeard1209.github.io/bumper-bash-party/wobble-rush/

## Rounds
- **Races:** Spinner Sprint (spinning bars, bumpers, rolling balls), Door Dash (fake vs solid doors), Tilt Trek (seesaws, sliding platforms, belts), Hammer Hall (swinging hammers, punching walls), Gate Crash (sliding gaps in the walls, sweepers, a backwards belt), Wrecking Run, Flipper Falls, and (Dec 20) Glacier Glide (ice), Belt Bazaar (belts that swap direction, sideways belts), Pebble Hop (stepping stones), Sky Stairs (a staircase into the sky), Windmill Way (giant windmill blades), Cannon Canyon (cannonball lanes with cover), Breezy Bridge (gusting fans), Twirl Town (carousel hopping), Boing Garden (bounce pads over the goo), Swing Set (swinging platforms, then hammers). New courses live in `src/courses.js`.
- **Obstacle pieces (Dec 20):** `src/segments.js` builds one obstacle idea per piece: Log Roll (logs rolling at you), Spin Logs, Flip Floors, Crumble Bridge (tiles drop after you step on them, synced by the host), Lift Bars, Turnstile, Slam Paddles, Slippy Slope, Lift Hop, Dropping Isles, plus Hammer Bridge, Sweeper Disc and Boing Gap. `buildChain()` strings pieces together (each one maybe mirrored), making Log Jam, Flip Flop, Sky Lift, Island Drop and the **Random Run** (four random pieces, new every time). New physics shape: `log` (a cylinder lying on its side). Bot path nodes can carry `ok(t)` (wait until safe), `yf(t)` (moving height), `exact` (no lane offset), `bl` (own steering); `hop` hazards are jumped, not fled.
- **Second batch of pieces (Dec 20):** Goo Flood (`kill` collider that rises), Barrel Roll (ring of slats, `hideAbove` draws only the lower half), Swing Ropes (`kind: 'rope'`: grab in the air, jump to let go; `p.rope` in sim.js), Moon Hop (`R.gravZones` low gravity), Pick a Path (one real bridge, fake tiles are fast crumble tiles), Hamster Drums, Laser Sweep, Pop-up Blocks. Courses: Goo Rush, Moon Swing, Pick & Pop. Piece-built courses run their pieces in reverse order on half of seeds (`reverse` option of `buildChain`).
- **Mirrored courses:** races in `MIRRORABLE` (rounds.js) run mirrored on half of seeds.
- **No safe spots:** every hazard section is checked so you can't stand somewhere nothing reaches (corners, edges, wall tops). Walls and glass are slick on top (`noStand`).
- **Survival (finals only, last one standing, no respawns; they keep getting harder until one is left):** Hex Drop (three floors of vanishing tiles), Spin Cycle (jump the low bar, dive under the high bar), Boulder Bowl (giant balls roll across the bowl, more and faster), Beat Bounce (tiles light up orange, count 1, 2, 3 with the music and drop on 4; the tempo keeps rising)
- **Hunt:** Tail Grab (hold a tail when time runs out), Egg Heist (two teams carry eggs to their nest, dive on carriers to steal, raid the other nest; golden eggs count 3)
- **Final:** Summit Scramble (climb the spiral tower, grab the crown)

## Shows
- **Party Points:** everyone plays 6 rounds and scores points. Rounds 1-5 are races (with the odd Tail Grab or Egg Heist); the bottom fifth is cut after rounds 3, 4 and 5. The final is always a stay-on-the-floor round (Hex Drop, Beat Bounce, Tile Twister...), last one standing wins.
- **Ghosts:** once you finish a race you're safe and turn into a see-through ghost of yourself. You pop back to the start and can run the course again for fun, but you can't touch anyone, break doors, crack tiles or tip seesaws.
- **Your best run:** your fastest finish on each race course is saved on this device (`src/bestghost.js`) and runs beside you as a golden ⭐ ghost next time. It is only a picture: it touches nothing, and nobody else sees it. Runs are stored relative to the course pieces, so the ghost still fits when the course comes back mirrored or with its pieces in another order. Random Run has no ghost.
- **No draws:** a round that is level when the clock runs out goes to overtime. Egg Heist plays on until one team is ahead (next score wins); a last-one-standing round plays on until one is left. Two players finishing or falling in the same instant are still ranked (further past the line first; further down fell first).
- **Knockout:** miss the cut and you're out. The final is a last-one-standing survival round.

Catch-up: players who are behind get a speed boost and start at the front; the leader wears a crown that slows them slightly.

## Controls
WASD/arrows move · Space jump · Shift or F dive · mouse or Q/E camera. Two players on one keyboard: P1 WASD/Space/Shift, P2 Arrows/Enter/Period (split screen). Gamepads and touch work too.

## Online
Play online → Host a room → share the 5-letter code. Peer-to-peer over WebRTC (PeerJS); the host's browser runs the match.

## Tech
Plain JavaScript modules, three.js and PeerJS from the shared `../vendor/` folder, no build step.
- `src/sim.js` physics (no three.js, runs in node), `src/rounds.js` courses, `src/bots.js` CPU players that predict moving obstacles, `src/game.js` show rules and netcode state
- `src/render.js`, `src/character.js`, `src/textures.js` graphics; `src/main.js` menus, HUD and loop; `src/audio.js` synthesized sound and music
