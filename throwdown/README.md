# Throwdown

A one-on-one fight game where the fighters move with motion recorded from the players' own phone videos.

- `src/sim.js`: fixed 60 Hz fight rules (frame data, blocking, ducking, named combos, knockdowns, Surge comeback). Pure JS, tested by `node tests/sim-test.mjs`.
- `src/grapple.js`: the ground game as data: positions, what each button does there, and the nine submissions with their real escapes. The rules that use it are in `src/sim.js` (DEFEND timing zone, submission set-up -> lock -> escape struggle -> tap).
- `src/ai.js`: CPU opponents (easy, normal, hard, pro).
- `src/fighter.js`, `src/render.js`, `src/main.js`: three.js fighters, arenas, HUD and menus.
- `assets/clips-*.json`: animation sets in a compact format (22 bones, Int16 quaternions).

## Ground clips

`node tools/author-grapple.mjs` writes `assets/clips-grapple.json`: two-body clips for every submission (both fighters, keyed in one shared frame so the bodies fit together), back control, and taking the back. `--probe NAME` prints the joints of a pair to check contacts. Every fighter loads these on top of their own set.

Transitions are two-body too: taking the back (`gBackT`/`gBackB`), turning in from the back (`gTurnT`/`gTurnB`), sweeps (`gSweepA<pos>`/`gSweepD<pos>`) and strikes from mount, side and back (`gpMount`, `gpSide`, `gpBack`). Their meta says how far apart the roots are as the move goes (`dk`, `off`) and when the fighter underneath turns round (`turn`), and `fighter.js` follows it.

Side control is keyed across the body: the fighter on top kneels beside the chest (`SIDE_AT` in `tools/author-grapple.mjs`), and `fighter.js` swings their root there, always on the far side facing the camera (both bodies are mirrored left-to-right when the pair faces the other way).

## Finish rate

`node tests/finish-rate.mjs [--n 60] [--check]` plays CPU fights over the whole roster at every skill pairing and prints how they end. `--check` fails unless 30-90% of same-skill fights finish by KO, TKO or submission (pro v pro used to go to the judges 97% of the time).

## Glitch hunt

`node tools/glitch-hunt.mjs [fights-per-level] [--only=a,b] [--skip=a,b] [--shots --kind=overlap-body]` (static server on :8123 at the repo root) drives the real page through CPU fights at every level and every ground move from every position (each submission defended, escaped and tapped), takedowns, pounces, stand-ups, TKOs and round ends, one tick at a time, and reports bodies passing through each other, teleports, animation pops, limbs through the mat and stuck states.

## Motion from video (runs locally, nothing is uploaded)

1. `python3 tools/pose/extract.py VIDEO track.json --fps 60 --model pose_landmarker_heavy.task` (MediaPipe Pose Landmarker).
2. `python3 tools/pose/segment.py track.json moves.json [--mirror] [--at hook=31.7] [--span knockdown=158.3-159.7]` finds the strikes, ducks, blocks and stance loop. Use `--mirror` for front-camera videos.
3. `node tools/pose/build-moves.mjs p1 moves.json ... [--skip frontKick,roundhouse]` retargets the moves onto the rig. Moves that weren't recorded are filled with the hand-tuned stand-ins from `tools/author.mjs`.

Raw videos are never committed (see `.gitignore`); only the joint motion is.

## Credits

- Bodies: Universal Base Characters by Quaternius (CC0).
- Fallback falls and get-ups: Universal Animation Library by Quaternius (CC0).
- Stand-in strikes and kicks: hand-authored keyframes (`tools/author.mjs`).

## Judges' scorecard

When a fight goes the distance the results screen opens on the scorecard: every round, each of the three
judges (`JUDGES` in `src/sim.js`, each with a visible leaning), the score, and the one or two things that won
them over (`notes`, from `judgePoints`), plus what each fighter did that round (`roundLog`). A fight stopped
after round 1 shows the cards as they stood. `tests/sim-test.mjs` checks that the reasons always match the card.

## Escape drills

Training > Practice > Escape drills (`ESC_DRILLS` in `src/main.js`): every position from underneath, stopping a
pass, every submission from the position it really comes from, then mounted all the way back to the feet. Each
is done twice: the partner lets you, then resists. Progress is kept in `localStorage` (`td-drills`).

## No draws

A fight that is level on the judges' cards after the last round goes to one sudden-victory round (`sudden` in
`src/sim.js`). That round alone decides it: every judge has to pick a winner for it (any edge counts; dead even
goes to whoever did more over the whole fight). `tests/sim-test.mjs` checks that no fight ends tied.

## Finish replays

Every finish is replayed in slow motion (`cueReplay` / `startReplay` in `src/main.js`): knockouts and stoppages
from 100 ticks before, taps from 170 ticks before (the lock-in fight). The replay is played by fight tick, not
by buffer entry, so it also works for the online guest (one snapshot every other tick). Online, the fight keeps
running under the replay (`stepSim`) and the result screen waits for the replay to end. The camera drops and
moves in when the finish is on the mat.

## Stand-in guards

`GUARDS` in `tools/author.mjs`: `std` (orthodox MMA guard: gloves by the face, elbows down) and `mt` (Muay Thai:
taller, squarer, gloves at eyebrow height). `clips-standin-mt.json` is the same moves from the `mt` guard; a
roster entry picks it with `clipset`. The block is a high-guard shell (`SHELL`). The old generic `STANCE` flared
the elbows above the shoulders; it is kept only as the base the ground poses were tuned on.
