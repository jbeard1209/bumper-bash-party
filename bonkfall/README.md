# Bonkfall

An original 3D party platform fighter for the browser. Hit people to raise their damage %, and the higher it gets, the farther they fly. Knock them past the edge of the screen to take a stock.

Play: https://jbeard1209.github.io/bumper-bash-party/bonkfall/

## What's in it
- 9 fighters, each with their own moves, 4 specials and a trait (sword and shield, axes, staffs, knives, crossbow, bones, fists).
- 9 stages: Castle Ramparts, Windmill Isles (wind + moving clouds), Hollow Graves (grabbing hands), Forge Depths (lava geysers), Red Dust Outpost (low gravity, moving lift), Training Grid, plus Drawbridge Keep (pit with a rising bridge), Crypt Lifts (riding coffin lifts) and Magma Steps (raised altar between fire grates).
- Shields, parries (tap guard right before a hit), rolls, air dodges, grabs and throws, ledges, techs (guard as you hit a wall or floor).
- Items: melon, pepper, feather, bubble, bomb, blaster, mallet.
- Modes: Stocks, Time, Hill Zone. Teams. 2 to 10 players, mixing local players, online players and CPUs (Easy, Normal, Hard, Expert).
- Comeback help: whoever is behind hits harder and takes less knockback, and gets a Surge when they respawn; the leader wears a crown and flies a bit farther.
- Online rooms: host a room and share the code or link. Peer-to-peer (PeerJS).

## Controls
- Keyboard (1 player): move WASD or arrows, jump Space, attack J, heavy K, special L, guard Shift, taunt Q.
- Keyboard (2 players on one keyboard): P1 WASD + Space/F/G/H/Left Shift, P2 arrows + I/K/L/;/J.
- Gamepad: A jump, X attack, Y heavy, B special, bumpers or triggers guard, right stick flick for heavy.
- Touch: floating stick on the left, buttons on the right.
- Attack + direction gives different moves. Hold heavy to charge. Special + up recovers.

## Tech
Plain JavaScript modules with three.js (shared `../vendor/`), no build step. The match simulation (`src/sim.js`, `src/fighters.js`, `src/stages.js`, `src/ai.js`) has no three.js import and runs in node for tests.

## Credits
- 3D characters, weapons and scenery: KayKit asset packs by Kay Lousberg (https://kaylousberg.com), CC0 1.0. Adventurers, Skeletons, Medieval Hexagon, Halloween Bits, Space Base, Dungeon Remastered, Prototype Bits.
- GLTFLoader, BufferGeometryUtils, SkeletonUtils from three.js (MIT).
- Sounds and music are synthesized in the browser.
