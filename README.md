# Bumper Bash Party 🏎️💥

A glossy, cartoony 3D kart party game for up to **10 racers**, made of friends on one screen, friends online, and CPU karts. It plays in any modern browser, on a computer or a phone, with nothing to install.

**Play it:** https://jbeard1209.github.io/bumper-bash-party/

## Just three moves

The game uses lane-dash controls, like an endless runner:

| | Player 1 | Player 2 | Phone |
|---|---|---|---|
| Go / brake | `W` / `S` | `↑` / `↓` | automatic, with a BRAKE button |
| Dash a lane left / right | `A` / `D` | `←` / `→` | swipe |
| Jump | `Space` | `/` or `Enter` | swipe up or tap |

Gamepads work too: use the stick to dash, RT or up to go, and A to jump. Power-ups fire the moment you grab a rainbow **?** box, so there's no item button.

## Six rounds

Each match is a run of short rounds, and every round is a different game:

| Round | What you do |
|---|---|
| 🏁 **Sunny Sprint** | Race to the finish line. Hop walls, dash around crates, and hit the boost pads. Coins make you slightly faster |
| 🪙 **Coin Canyon** | Grab the most coins. Ram someone from behind to steal theirs |
| 🌋 **Lava Escape** | Outrun a wall of lava that keeps speeding up. The last kart driving wins |
| ❄️ **Frosty Slalom** | Drive through flag gates on slippery ice, where dashing is slow, and watch for rolling snowballs |
| ☁️ **Cloud Hopper** | Race across a sky road full of holes |
| 💣 **Hot Potato** | Bump people to pass the bomb before it blows |

## Catch-up rules (winning gets harder)

- **The crown:** the match leader wears a 👑 that makes them 7% slower.
- **Underdog boost:** players behind in the match get up to +14% speed, and anyone behind *within a round* gets a small extra boost.
- **Smarter power-ups:** losing players get ☄️ Comet and 🦖 Mega Kart. Leaders mostly get 🚀 Turbo, 🛡️ Shield and 🧲 Magnet.
- **Comeback bonus:** win a round from last place for +3 points.
- **Rising stakes:** rounds 4 to 6 are worth ×1.5 points, and round 7 on is worth ×2.
- **Match point:** reaching the target puts you on MATCH POINT. You then have to *win a round* to win the match.

## Online play

Pick **🌐 Play online**. One player hosts and gets a 5-letter room code and a join link, and everyone else joins from their own device. The host's browser runs the game, and the other players send their controls. It connects peer to peer over WebRTC, using the free PeerJS signalling server. Some very strict networks block this.

## Run it locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

## Tech

Plain JavaScript with [three.js](https://threejs.org) and [PeerJS](https://peerjs.com), both vendored in `vendor/` under the MIT license. There's no build step. Tracks are generated from a seed, so every player builds the same course. All the sounds and music are synthesized in code.
