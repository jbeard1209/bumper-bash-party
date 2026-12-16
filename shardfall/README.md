# Shardfall 💎

A colorful top-down robot arena brawler for **1 to 10 players**: friends on one screen, friends online with a room code, and smart bots. Runs in any modern browser on a computer, tablet or phone. Nothing to install.

**Play:** https://jbeard1209.github.io/bumper-bash-party/shardfall/

## Heroes
Eight battle bots, each with an attack and a ★ Super that charges as you land hits.

| Hero | Role | Attack | Super |
|---|---|---|---|
| Nova | Sharpshooter | Long-range laser bolts | Piercing Lance through a whole line |
| Tusk | Tank | Close-range scrap shotgun | Bulldozer charge that smashes walls |
| Pip | Thrower | Bombs lobbed over walls | Big Boom that destroys cover |
| Ember | Brawler | Flame burst cone | Ring of fire that blasts enemies away |
| Moss | Healer | Spore pods: hurt enemies, heal friends | Healing Bloom Totem |
| Vex | Assassin | Fast twin slashes | Shadow Leap (untouchable in the air) |
| Tide | Controller | Wide piercing waves that slow | Whirlpool that drags enemies in |
| Gizmo | Builder | Rapid twin rivets | Sentry Bot turret |

Everyone also has a **dodge roll** with a split second of invulnerability, **3 ammo bars** that refill, and heals when out of combat. **Bushes** hide you.

## Modes
- **💎 Shard Rush**: grab crystals from the center mine; hold 10 as a team for 15 seconds.
- **⭐ Bounty**: knockouts earn stars, and players on a streak are worth more.
- **🔥 Hot Zone**: stand in the zone to fill your meter to 100%.
- **🥊 Knockout**: no respawns, best of 3 rounds, the storm closes in.
- **☠️ Showdown**: free-for-all (or duos), break boxes for power cubes, last one standing as the storm shrinks.

## Arenas
- Team arenas: Sunny Meadow, Crystal Canyon, Lazy Lagoon, Bramble Maze, Frozen Fort, Dusk River.
- Showdown arenas: Sunken Ruins, Mushroom Grove, Frostbite Peaks.

## Comebacks
The team that's behind gets an **Underdog** boost (harder hits, faster supers, quicker respawns). Whoever lost the last match starts the next one with super charge. Knockout round losers get a shield.

## Controls
- Mouse + WASD: aim with the mouse, click to attack, right-click / E for super, Space to dodge.
- Keyboard left (WASD + F/G/Space) and keyboard right (arrows + . / ,) for two players on one keyboard, with auto-aim.
- Gamepads: sticks to move and aim, RT attack, LT super, A dodge.
- Touch: floating move stick, drag the attack stick to aim and release, tap to auto-aim.

## Online
Host online shows a 5-letter code (and a share link). Friends tap **Join with code**. Peer-to-peer via PeerJS; the host's browser runs the match.

## Tech and credits
Plain JavaScript + three.js (shared `../vendor`), no build step. `src/sim.js` (rules) and `src/bots.js` (AI) have no three.js imports, so they can be tested in node.
- Robot hero model: "RobotExpressive" by Tomás Laulhé (Quaternius), CC0, modified by Don McCurdy.
- Grass, cloud, flag, blaster models and sound effects: Kenney Starter Kits, CC0.
- Font: Lilita One (SIL Open Font License, see `assets/fonts/OFL.txt`).
