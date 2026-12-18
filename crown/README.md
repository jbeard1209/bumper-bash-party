# Crown Snatch

Original strategy party game for 2 to 4 players (CPU, couch, online). Replaces Gambit Rush.

**The idea:** grab the crown and hold it to score a point on every beat. Everyone else spends
energy to drop pieces where they stand. On every beat each piece strikes its pattern (lines,
diagonals, L-jumps, a ring) and then steps toward the crown. Get struck while wearing the crown
and it jumps to whoever hit you. Walk into enemy pieces to kick them apart.

Chess gives the pieces and the thinking (threat lines, forks, blocking, mating nets around the
crown wearer). Card battlers give the deck of 8 / hand of 4, energy tempo, real-time pressure and
short matches. Catch-up: the crown gets heavier (slower) the closer you are to winning, the wearer
can't play cards, and players who are behind charge energy faster.

## Files
- `src/sim.js` rules, pure (no DOM / three), deterministic per seed, snapshots for online
- `src/ai.js` CPU levels (Easy / Normal / Hard), reads only what a player sees
- `src/render.js` three.js view: instanced tiles + threat overlay, pooled FX, shaders warmed on load
- `src/main.js` menus, HUD, input, local / couch / online loop
- `src/input.js` keyboard halves, gamepads, touch stick
- `src/net.js` PeerJS rooms via `shared/netkit.js` (host runs the match, 20 Hz snapshots)
- `tests/botsim.mjs` headless CPU-vs-CPU balance runs

## Design research and prototypes
Six rule sets were prototyped as headless sims with bots before building (free-move hunt, beat-step
hunt, territory, siege, crown chase, crown chase with hunting pieces). Territory had no skill
gradient, siege ended in seconds, beat-step drew 60% of games, and plain hunt timed out. Crown chase
with hunting pieces won: decisive ~1.5 min matches, about 5 crown swaps a match between equal
players, and a clear skill ladder between CPU levels.
