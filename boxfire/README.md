# Boxfire

A fast, blocky first-person arena shooter that runs in any modern browser. Original game.

**Play:** https://jbeard1209.github.io/bumper-bash-party/boxfire/

## What's in it
- **Movement:** slide (crouch while running), hold jump to bunny-hop, air-strafe to gain speed, glowing launch pads.
- **5 guns:** Pulse Rifle, Buzz SMG, Scatter Cannon, Longshot Rail (scope), Hand Cannon.
- **4 modes:** Frenzy (free-for-all), Weapon Ladder (gun swaps every 2 kills), Hill Hold (king of the hill that moves), Squad Clash (teams; humans team up by default).
- **5 arenas:** Sunbaked Plaza, Frostline Depot, Neon Heights, Canopy Ruins, and Random Remix (a new fair arena every match).
- **Bots (0-9):** Chill / Normal / Sharp. They use real line of sight, hear gunfire, path-find, strafe, grab health and play the objective.
- **Catch-up:** players behind become Underdogs (up to +30% damage, faster respawn). The leader wears a crown visible through walls and is worth 2 points in Frenzy.
- **Online:** one player hosts and gets a 5-letter room code; others join from any device. Up to 10 players including bots. Peer-to-peer, no server.
- **Touch controls** on phones and tablets.

## Controls
WASD move · mouse aim · click shoot · right-click scope · Space jump · Shift/C crouch & slide · R reload · Tab scores · Esc menu

## Tech
Plain JavaScript, [three.js](https://threejs.org) r187 and [PeerJS](https://peerjs.com) (both vendored in `vendor/`, MIT). No build step: serve the folder with any static server.
