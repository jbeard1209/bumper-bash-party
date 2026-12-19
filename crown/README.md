# Crown Snatch

Original live strategy game for 2 to 6 players (vs CPU, couch on one screen, or online).
Replaced Gambit Rush. This is version 4 (Dec 19): lasting territory, slower, wider boards.

**The idea:** squares your pieces walk over or cover are painted your colour and **stay** yours
after the piece moves on or dies. Neutral ground paints at once. When an enemy piece stands on
or covers your ground, the square goes striped (contested); if they hold it alone for 3 s it
flips to them (a Banner nearby makes it 1.5 s). Two players covering one square freeze it. Home
squares round each throne never change hands. You only drop on your own colour, so you build a
chain outward. Pieces walk faster on their own colour (x0.85 step time) and slower on an enemy's
(x1.35). Pieces act on their own: marchers walk their lane, guards stay put, everyone strikes
what is in their zone.

**Objective:** your meter fills from the crown's shrine (fast) and from your painted share of
the board (slowly). The crown sits on one shrine at a time, alternating between the centre and
an outer shrine (every outer shrine once per lap), moving every 45 s with a 12 s warning. First
to 100 wins (Quick 60, Long 150), or be the last throne standing, or have the fullest meter
when time runs out.

**Pace:** energy caps at 6 and refills 1 per 4.2 s. Your whole 8-card deck is always in hand;
a played card recharges for 4 + 3.5 x cost seconds before it can be played again, so no card can
be spammed and the Champion is one at a time. Every piece needs 1 s to load. You choose its
facing when you drop it (press and drag), and you can turn a piece later for 1 energy.
Catch-up: +5 % energy per 10 meter points behind the leader (max +30 %).

## Pieces
| Piece | Cost | What it does |
|---|---|---|
| Runner | 2 | Fast, never fights: runs on painting every square it crosses, turns aside at edges and pieces, lasts 15 s |
| Lancer | 3 | Marches, stabs up to 2 ahead and knocks the target back a square |
| Hopper | 3 | Jumps 2 at a time over anything, strikes the 4 corners |
| Archer | 3 | Stays, shoots up to 4 ahead. Fragile |
| Warden | 3 | Stays, tough, guards all 8 squares round it; allies next to it take 1 less damage per hit |
| Banner | 3 | Stays, never fights, claims every square within 2 and takes enemy ground there twice as fast |
| Ram | 4 | Marches straight on, ignores shrines, hits thrones for 5 |
| Champion | 5 | Turns to face the nearest enemy, guards all round and 2 ahead. One at a time |
| Wall | 1 | Blocks a square and lines of fire for 40 s, holds the 8 squares round it, 14 health, bites back for 2 |
| Frost | 3 | Freezes enemy pieces in a 3x3 for 6 s and chips 3 health |
| Powder Keg | 3 | 4 damage in a 3x3 after 1.2 s |

Marchers stop on shrines and walk round rocks. Decks are 8 cards (a card can be in twice), all in hand.

## Boards
2 players: 21x11 field (v4 widened every board by about a third). 3, 5 and 6: round boards. 4: a cushion-shaped quad with a throne on each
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
