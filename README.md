# Bumper Bash Party 🏎️💥

A cartoony 3D kart party game for 2 to 8 players, playable in any modern browser. No install needed.

Each match is a series of short rounds, and every round is a different game:

| Round | What you do |
|---|---|
| 🏁 **Sunny Speedway** | 3-lap race with drifting, mini-turbos, boost pads and items (split screen) |
| 🪙 **Coin Canyon** | Grab coins, and ram rivals to knock theirs loose |
| 🎨 **Candy Paint** | Paint the most floor tiles in your color |
| ❄️ **Frosty Summit** | King of the hill on slippery ice. A contested zone scores for nobody |
| ☁️ **Sky Sumo** | Knock everyone off a shrinking floating island (3 lives each) |
| 🌋 **Lava Spin** | Hop over spinning beams and dodge falling rocks |

## Catch-up rules (winning gets harder)

- **The crown:** the match leader wears a 👑 that makes their kart 7% slower and makes them drop extra coins.
- **Underdog boost:** players behind in the match get up to +14% speed, and anyone behind *within a round* gets a small extra boost.
- **Smarter items:** players who are losing get stronger items (Mega Kart, Shockwave, Triple Turbo). Leaders get mostly Turbos and Shields.
- **Comeback bonus:** win a round from last place for +3 points.
- **Rising stakes:** rounds 4 to 6 are worth ×1.5 points, and round 7 on is worth ×2.
- **Match point:** reaching the target puts you on MATCH POINT. You then have to *win a round* to win the match.

## Controls

| | Player 1 | Player 2 |
|---|---|---|
| Drive | `W A S D` | Arrow keys |
| Hop / drift (hold while turning) | `Space` | `/` or `Enter` |
| Use item | `Q` or `E` | `.` or `'` |

Players 3 and 4 use gamepads (A = gas, B = brake, X = hop, Y = item). Gamepads 1 and 2 also work for players 1 and 2. `M` mutes and `Esc` pauses.

CPU karts can fill out the field, so a 2-player match still feels like a free-for-all.

## Online play

Choose **🌐 Play online**. One player picks **Host** and gets a 5-letter room code and a join link. Everyone else picks **Join**, or just opens the link, from any computer or phone. The host's browser runs the game, and the other players send their controls. Connections go peer to peer over WebRTC, using the free PeerJS signalling server. Very strict networks, like some school or office Wi-Fi, can block peer-to-peer connections.

## Run it locally

ES modules need a web server, so opening `index.html` straight from disk won't work. From this folder, run:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Tech

Plain JavaScript with [three.js](https://threejs.org) (vendored in `vendor/`, MIT license). There's no build step. All the sounds and music are synthesized in code.

## Roadmap

- [x] Online play across devices (host plus room code, peer to peer via PeerJS)
- [x] Touch controls for phones and tablets
- [ ] More rounds and arenas
