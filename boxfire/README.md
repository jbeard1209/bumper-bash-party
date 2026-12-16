# Boxfire

A fast, blocky first-person arena shooter that runs in any modern browser. Original game.

**Play:** https://jbeard1209.github.io/bumper-bash-party/boxfire/

## What's in it
- **Movement:** slide (crouch while running), hold jump to bunny-hop, air-strafe to gain speed, glowing launch pads.
- **5 guns:** Pulse Rifle, Buzz SMG, Scatter Cannon, Longshot Rail (scope), Hand Cannon.
- **5 modes:** Frenzy (free-for-all), Weapon Ladder (gun swaps every 2 kills), Hill Hold (king of the hill that moves), Squad Clash (teams; humans team up by default), Bot Siege (co-op: survive 10 waves of bots with shared lives).
- **5 arenas:** Sunbaked Plaza, Frostline Depot, Neon Heights, Canopy Ruins, and Random Remix (a new fair arena every match).
- **Bots (0-9):** Chill / Normal / Sharp. They use real line of sight, hear gunfire, path-find, strafe, grab health and play the objective.
- **Catch-up:** players behind become Underdogs (up to +30% damage, faster respawn). The leader wears a crown visible through walls and is worth 2 points in Frenzy.
- **Online:** one player hosts and gets a 5-letter room code; others join from any device. Up to 10 players including bots. Peer-to-peer, no server.
- **Kit:** every life you carry a Snap Pistol sidearm (Q / 1 / 2 / scroll), 2 grenades (G, jump on your own for a rocket-jump) and a Dash (E).
- **Kill streaks:** 3 = radar on the minimap, 5 = overshield, 7 = Hyper mode. Enemies also blip on the minimap when they fire.
- **XP and levels** saved in your browser, shown next to your name.
- **Graphics:** Kenney 3D characters and blasters recolored per player, real-sky image lighting, bloom, ambient occlusion, SMAA, color grade. Low / Medium / High in Settings.
- **Touch controls** on phones and tablets.

## Controls
WASD move · mouse aim · click shoot · right-click scope · Space jump · Shift/C crouch & slide · Q swap · G grenade · E dash · R reload · Tab scores · Esc menu

## Credits
- 3D models, sprites and sound samples: [Kenney](https://kenney.nl) (CC0), from the Starter Kit FPS and Starter Kit 3D Platformer.
- HDR skies: [Poly Haven](https://polyhaven.com) (CC0): Quarry 01, Moonless Golf.

## Tech
Plain JavaScript, [three.js](https://threejs.org) r187 and [PeerJS](https://peerjs.com) (both vendored in `vendor/`, MIT). No build step: serve the folder with any static server.
