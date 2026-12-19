# Bolt Brawl 🤖

_Formerly Shardfall. The folder and links keep the old name so existing links work; https://jbeard1209.github.io/bumper-bash-party/bolt-brawl/ also opens it._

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
- **⚽ Strike Ball**: grab the ball and carry or kick it into the other team's goal. Attack kicks, Super is a power kick that smashes walls. First to 2 goals; overtime if tied.
- **🔋 Core Breach**: each team guards a power core near its base. Break the enemy core to win; at the buzzer the team with more core left wins. Cores mend slowly if left alone. Plays on its own arena, **Reactor Yard** (cores tucked behind cover with two flank lanes), or any team arena.
- **🏆 Ranked ladder** (main menu): solo 3v3 matches against bots, a different mode each time. Win +30 (+5 per win streak, up to +15; +5 for MVP), lose -20, never drop out of a tier you reached. Bronze, Silver, Gold, Platinum, Diamond (three divisions each), Champion. Bot skill scales with rank (src/ladder.js; points and tiers are shared with Turbo Goal in shared/ladder.js). Progress saved in localStorage `sf_ladder`.
- **☠️ Showdown**: free-for-all, break boxes for power cubes, last one standing as the storm shrinks. **Duo Showdown** (lobby Format: Duos): every robot plays in a pair; humans can share a duo or each get a bot partner; a partner knocked out before 110 s comes back next to you after 8 s while you're standing; bots stay near their partner.
- **⭐ Featured** (main menu): one mode + arena, new every two weeks, the same on every device (`featured()` in data.js).
- **Monthly twist**: in its featured month (January 2027: ⚡ Overcharge, supers charge twice as fast and start half full), about 1 match in 5 with a person playing gets the twist; the brief says so. Schedule in `shared/twist.js`.
- **Skins**: Factory, Gold, Chrome, Midnight, Candy, Jungle, Frost, Lava for every robot, all free, picked in the hero picker. Cosmetic only; they show online too.

## Arenas
- Team arenas: Sunny Meadow, Crystal Canyon, Lazy Lagoon, Bramble Maze, Frozen Fort, Dusk River.
- Strike Ball pitches: Sunny Pitch, Splash Court (the ball rolls over water, players can't), Twilight Arena.
- Showdown arenas: Sunken Ruins, Mushroom Grove, Frostbite Peaks.

## Comebacks
The team that's behind gets an **Underdog** boost (harder hits, faster supers, quicker respawns). Whoever lost the last match starts the next one with super charge. Knockout round losers get a shield.

## Controls
- Mouse + WASD: aim with the mouse, click to attack, F to auto-shoot the nearest enemy, Space for super (E also works), Shift to dodge. Settings has an Auto-aim switch.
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

## Balance
Hero numbers live in `src/data.js`. They're tuned with headless bot-vs-bot matches (`sim.js` + `bots.js` run in node): every hero should land between about 44% and 56% win rate across the team modes. Every team mode has its own small per-hero tweaks (`MODES.<mode>.heroMods`: hp, dmg, spd, heal multipliers), because objectives favor different heroes (brawlers win contested zones, sharpshooters win open bounty fights). The Heroes screen shows the tweak for the selected mode. Re-run the sims after any number change.
