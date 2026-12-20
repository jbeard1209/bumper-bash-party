# Throwdown

A one-on-one fight game where the fighters move with motion recorded from the players' own phone videos.

- `src/sim.js`: fixed 60 Hz fight rules (frame data, blocking, ducking, named combos, knockdowns, Surge comeback). Pure JS, tested by `node tests/sim-test.mjs`.
- `src/grapple.js`: the ground game as data: positions, what each button does there, and the nine submissions with their real escapes. The rules that use it are in `src/sim.js` (DEFEND timing zone, submission set-up -> lock -> escape struggle -> tap).
- `src/ai.js`: CPU opponents (easy, normal, hard, pro).
- `src/fighter.js`, `src/render.js`, `src/main.js`: three.js fighters, arenas, HUD and menus.
- `assets/clips-*.json`: animation sets in a compact format (22 bones, Int16 quaternions).

## Ground clips

`node tools/author-grapple.mjs` writes `assets/clips-grapple.json`: two-body clips for every submission (both fighters, keyed in one shared frame so the bodies fit together), back control, and taking the back. `--probe NAME` prints the joints of a pair to check contacts. Every fighter loads these on top of their own set.

## Motion from video (runs locally, nothing is uploaded)

1. `python3 tools/pose/extract.py VIDEO track.json --fps 60 --model pose_landmarker_heavy.task` (MediaPipe Pose Landmarker).
2. `python3 tools/pose/segment.py track.json moves.json [--mirror] [--at hook=31.7] [--span knockdown=158.3-159.7]` finds the strikes, ducks, blocks and stance loop. Use `--mirror` for front-camera videos.
3. `node tools/pose/build-moves.mjs p1 moves.json ... [--skip frontKick,roundhouse]` retargets the moves onto the rig. Moves that weren't recorded are filled with the hand-tuned stand-ins from `tools/author.mjs`.

Raw videos are never committed (see `.gitignore`); only the joint motion is.

## Credits

- Bodies: Universal Base Characters by Quaternius (CC0).
- Fallback falls and get-ups: Universal Animation Library by Quaternius (CC0).
- Stand-in strikes and kicks: hand-authored keyframes (`tools/author.mjs`).
