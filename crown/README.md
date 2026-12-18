# Crown Snatch

Original real-time strategy duel for 2 commanders (vs CPU, couch on one screen, or online).
Replaced Gambit Rush; this is version 2 (Dec 18), rebuilt so you never move anything yourself.

**The idea:** you are the commander. Pick a card, pick a tile on your side, and that piece walks
out and thinks for itself. A crown drops in the middle on a timer. A Pawn or Queen grabs it and
walks it home by the safest road, then kneels at your throne for 1.2 s to score. First to 3 crowns
wins, or break the enemy throne. Energy fills over time (double in the last minute), so *when*
you play matters as much as *what* and *where*.

Chess gives the pieces and the positional thinking (lines of attack, screens, forks around the
carrier, knights leaping walls). Card battlers give the deck of 8 / hand of 4, energy tempo and
timing. Pieces show their minds: dotted lines show who each piece hunts, a gold line shows the
carrier's road home. Catch-up: +15 % energy per crown behind.

## Pieces
Pawn (grabs + carries), Knight (leaps in L shapes, hunts the carrier), Bishop (ranged 3),
Rook (slow tank that marches on the throne), Thief (steals the crown on touch, can't pick it
off the ground), Queen (carrier that fights), Tower (stationary for 25 s), Wall (3 blocks for
20 s), Powder Keg (3x3 blast after 1 s), Frost (freeze 3x3 for 3 s).

## Files
- `src/sim.js` rules, pure (no DOM / three), deterministic per seed, clone() for look-ahead, snapshots for online
- `src/ai.js` commanders: Chill and Normal are rule bots, Sharp plays a few seconds ahead in a copy of the match (spread over frames)
- `src/render.js` three.js view: instanced tiles + overlay, pooled FX, 2D label layer, shaders warmed on load
- `src/main.js` menus, HUD, click/drag/keys deploy, local / couch / online loop
- `src/input.js` keyboard halves and gamepads (cursor, pick, place). Mouse and touch are in main.js. No right-click.
- `src/net.js` PeerJS rooms via `shared/netkit.js` (host runs the match, 20 Hz snapshots, guest sees the board turned)
- `tests/balance.mjs` headless commander-vs-commander matches

## Design research and tests
The first version (a crown wearer you ran around with) was too twitchy. For v2 the rules were
tuned with headless bot matches until planning beat reflex-free spam:
- a look-ahead commander beats one-card spam decks (pawn 88 %, knight, queen, rook 100 %)
- deeper look-ahead (7 s) beats shallow (2 s) 88 %, and beats a rule bot that ignores timing 88 %
- CPU ladder: Sharp beats Normal, Normal beats Chill ~77 %, Chill beats random
Tuning that came out of it: smaller deploy zones (crown 3 tiles away), slower carriers, a 1.2 s
crowning kneel (time to answer), Thief can't pick up loose crowns, cheaper Knight/Queen stats.
