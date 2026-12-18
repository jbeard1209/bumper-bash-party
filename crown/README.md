# Crown Snatch

Original live strategy game for 2 to 6 players (vs CPU, couch on one screen, or online).
Replaced Gambit Rush. This is version 3 (Dec 18): fully live, slow enough to think.

**The idea:** every square on the board belongs to whoever's pieces cover it. A square two
players both cover is contested (striped) and nobody can drop there; squares nobody covers are
neutral. You only drop pieces on your home squares (round your throne) or on ground you own, so
you build a chain of territory outward. Pieces then act on their own: marchers walk their lane,
guards stay put, everyone strikes what is in their zone.

**Objective:** the crown sits on one shrine at a time. It starts in the centre, then alternates
between the centre and an outer shrine (every outer shrine once per lap), moving every 45 s. The
next shrine glows 12 s ahead. Own the crown's square alone to fill your meter. First to 100 wins
(Quick 60, Long 150), or be the last throne standing, or have the fullest meter when time runs out.

Every piece needs 1 s to load before it claims or fights. You choose its facing when you drop it
(press and drag), and you can turn a piece later for 1 energy. Catch-up: +5 % energy per 10
meter points behind the leader (max +30 %).

## Pieces
| Piece | Cost | What it does |
|---|---|---|
| Scout | 1 | Marches, strikes the 3 squares ahead |
| Lancer | 3 | Marches, stabs up to 2 ahead |
| Hopper | 3 | Jumps 2 at a time over anything, strikes the 4 corners |
| Archer | 3 | Stays, shoots up to 4 ahead. Fragile |
| Warden | 3 | Stays, tough, guards all 8 squares round it |
| Banner | 3 | Stays, never fights, claims every square within 2 |
| Ram | 4 | Marches straight on, ignores shrines, hits thrones for 5 |
| Champion | 6 | Turns to face the nearest enemy, guards all round and 2 ahead. One at a time |
| Wall | 1 | Blocks a square and lines of fire for 40 s, 14 health, bites back for 2 |
| Frost | 2 | Freezes enemy pieces in a 3x3 for 5 s and chips 2 health |
| Powder Keg | 3 | 4 damage in a 3x3 after 1.2 s |

Marchers stop on shrines and walk round rocks. Decks are 8 cards (a card can be in twice), you hold 4.

## Boards
2 players: 15x9 field. 3, 5 and 6: round boards. 4: a cushion-shaped quad with a throne on each
side. Shrines are the centre plus one between each pair of neighbouring seats. The board is turned
so your own throne is always nearest you.

## Files
- `src/sim.js` rules, pure (no DOM / three), deterministic per seed, clone() for look-ahead, snapshots for online
- `src/ai.js` commanders: Chill is a rule bot, Normal and Sharp play the match forward in copies (spread over frames); Sharp models its opponents as rule bots
- `src/render.js` three.js view: instanced tiles + territory overlay, pieces whose gold parts point where they strike, 2D label layer, shaders warmed on load
- `src/main.js` menus, HUD, click / drag / keys / pads, local, couch and online loop
- `src/input.js` keyboard halves and gamepads. Mouse and touch are in main.js. No right-click.
- `src/net.js` PeerJS rooms via `shared/netkit.js` (host runs the match, 20 Hz snapshots, up to 5 guests)
- `tests/balance.mjs` headless CPU-vs-CPU matches (ladder, seat fairness, spam decks)

## How the rules were chosen (headless bot matches)
- Objective: land share as the score snowballed (0 % comebacks). Fixed shrines gave few lead
  changes. A moving crown gave the most lead changes and 50-80 % comebacks, so it won.
- Facing matters: Sharp beats a copy of itself that never chooses facing 12-4.
- Spam: Sharp beats one-card decks of Scout, Ram, Warden, and a greedy Champion/Ram/Lancer/Warden
  deck. Champion spam beat everything until the Champion became one-at-a-time.
- CPU ladder (2 players, final rules): Sharp beats Chill 22-6 and Normal 9-5; Normal beats Chill 20-8.
- Fairness: an even-strength clash trades blows in the same instant (no first-mover edge),
  seeds are hashed (deck shuffles were biased by seat), marchers step round rocks toward the
  middle (a rule that once depended on piece numbers favoured the bottom seat), CPU tie-breaks
  never depend on scan or shrine order, and the 6-seat board keeps the 8 straight lines out of
  the centre clear (straight-facing seats had an open road, diagonal ones hit rocks). Checked
  with 60-120 Chill-vs-Chill games per seat count: every seat lands near an equal share.
- Readability: each hand card shows a little grid of what it covers; marching pieces show a
  walk arrow on the square they step to next. A 6-step Tutorial plays out in a real match.
- Crown fill rate grows with the number of seats so 4-6 player matches finish in about 6-8 minutes.

## Polish pass (Dec 18 late)
- Deck test: Sharp with any one card doubled vs Sharp with the default deck. No card dominates
  (best 8-4, most 5-7); time-outs were rare (no stalemates).
- Frost was a trap card (a two-Frost deck lost 1-11): now 5 s and 2 damage, and CPUs aim spells
  at whoever holds the crown's shrine. A two-Frost deck now wins 8-4 against the default.
- Pieces topple and sink when they die; squares pop when they change hands.
- Frost and Wall checked in Powder Keg's slot of the default deck, Sharp vs Sharp, 48+ games each:
  both land near even. Wall was a trap card (two-Wall deck 1-11), now 14 health, 40 s, and bites
  back for 2 at any piece hitting it from next door; CPUs place walls where the fighting is.
