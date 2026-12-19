# Bumper Bash Party 🏎️⭐

A glossy, cartoony 3D kart party game for up to **10 racers**: friends on one screen, friends online, and CPU karts. It plays in any modern browser, on a computer or a phone, with nothing to install.

**Play it:** https://jbeard1209.github.io/bumper-bash-party/kart/ (the [game hub](https://jbeard1209.github.io/bumper-bash-party/) lists every game)

The hub also runs **Game Night**: pick who's playing and 3 to 5 games, play them in a row, and it keeps a running score (results are filled in automatically when a game reports them, or you tap who won). It also shows the **monthly twist**: one game per month has a special rule that turns up in about 1 match in 5 (`shared/twist.js`).

## The goal: Star Chase

There's one glowing star. **Whoever holds it scores every second**, and points count double in the last 10 seconds. Everyone else is hunting the holder:

- **Ram** the holder from behind, or **slam** into them while changing lanes, to steal the star.
- **Zap** them from close range with energy.
- If the holder **crashes** into a barrier or falls off, the star flies down the road for anyone to grab.

**Nobody can pass the star:** the holder, or the loose star, is always the front of the pack (the golden line across the road), so everyone else is always hunting from behind. The star is heavy, so the holder is a little slower and only gets defensive power-ups. Anyone who falls far behind the star gets pulled back into the hunt. With only two players it becomes a tense 1v1 chase where the chaser recharges faster. Add CPU karts for more chaos.

## Controls: go, change lanes, jump, and one ⚡ Action button

| | Player 1 | Player 2 | Phone |
|---|---|---|---|
| Go / brake | `W` / `S` | `↑` / `↓` | automatic, with a BRAKE button |
| Change lanes | `A` / `D` | `←` / `→` | swipe |
| Jump | `Space` | `Return` (Enter) | swipe up or tap |
| ⚡ Action | `E` or `Left Shift` | `Right Shift` or `/` | ⚡ button |

Gamepads work too: stick to steer, RT to go, A to jump, X to use Action.

**Energy** (the blue bar) fills up over time and when you grab blue sparks. **Action** does the smart thing: **Zap** (half a bar) if the star holder is just ahead of you, otherwise **Dash** (a third of a bar), a burst of speed that blasts you straight through barriers.

**Air tricks:** press jump again in mid-air to flip. Land it for a speed boost and energy; land mid-flip and you wipe out. **Close calls** fill energy too: hop a wall, or skim right past one at speed.

**Between rounds:** Space or Return presses Ready, Next round, Rematch and Resume.

**Practice:** pick Practice on the title screen for a guided solo run: drive, change lanes, jump, air trick, Dash, grab the star, hold it, then steal it back from a CPU. No clock, no score.

Every racer also gets their own helmet look (mohawk, cat ears, horns, antenna, halo and more), so karts of the same type are easy to tell apart.

**Barriers are solid.** Hop the low red-and-white walls. The tall purple towers can't be jumped, so steer around them or Dash through. Rainbow **?** boxes give a power-up right away: 🚀 Turbo, 🛡️ Shield, 🧲 Magnet, ⚡ Full charge, 🦖 Mega, ☄️ Comet.

## Pick a ride

| Ride | Strength |
|---|---|
| 🏎️ All-rounder | Good at everything |
| ⚡ Racer | Fastest and nimblest, but gets shoved around (long nose, big rear wing) |
| 🛡️ Bruiser | Heavy: wins every bump and shrugs off hits (bull bar, roll cage) |
| 🔋 Techie | Energy recharges 50% faster, and Zaps reach further |
| 🦘 Hopper | Jumps higher, and air tricks give a bigger boost |

## CPU karts

CPU drivers dodge barriers, time their jumps, and hunt the holder: they line up behind to ram, swerve in to side-bash, Zap from range, and Dash through towers when boxed in. A CPU holding the star weaves away from chasers and bursts away from Zap range. They flip off ramps when there's time to land it. Pick **Chill**, **Normal** or **Spicy** in match setup.

## Rounds

| Round | Twist |
|---|---|
| ⭐ **Star Chase** | The classic, on a sunny meadow track |
| ❄️ **Frosty Star** | Icy road: lane changes are slow, and giant snowballs roll at you |
| ☁️ **Sky Star** | A road in the clouds full of holes. Fall with the star and you lose it |
| 🌃 **Neon Night** | Two stars at once on a glowing night track |
| 👑 **Star Royale** | The lowest scorer is knocked out every few seconds. Last kart driving wins (3+ racers) |
| 🤝 **Team Star** | Two teams, one star: every second a teammate holds it scores for the whole team. Teammates can't steal from each other. Two players are always teamed up against the CPUs (4+ racers) |
| 🌋 **Lava Escape** | Party round: outrun a lava wall. The last kart driving wins |
| 💣 **Hot Potato** | Party round: bump or Zap people to pass the bomb before it blows |

## Record yourself

In match setup, each player can record:

- **🎤 A voice taunt** (2.5 seconds). It plays when you grab the star and when you win.
- **💃 A victory dance** (3 seconds, from your webcam). A hologram of you does your dance above your kart when you grab the star, and you dance on the winner's podium.

The dance uses Google's MediaPipe body tracker, loaded from a CDN the first time. Recordings stay in your own browser and are never uploaded. They play on your own screen only, not on other players' screens in online games.

## Catch-up rules (winning gets harder)

- **The crown:** the match leader wears a 👑 that makes them 7% slower.
- **Underdog boost:** players behind in the match get up to +14% speed, plus a small boost when behind in the round.
- **Smarter power-ups:** losing players get ☄️ Comet, 🦖 Mega and ⚡ Full charge more often.
- **Comeback bonus:** win a round from last place for +3 points.
- **Rising stakes:** rounds 4 to 6 are worth ×1.5 points, and round 7 on is worth ×2.
- **Match point:** reaching the target puts you on MATCH POINT. You then have to *win a round* to win the match.

## Online play

Pick **🌐 Play online**. One player hosts and gets a 5-letter room code and a join link, and everyone else joins from their own device. The host's browser runs the game, and the other players send their controls. It connects peer to peer over WebRTC, using the free PeerJS signalling server. Some very strict networks block this.

## Run it locally

```sh
python3 -m http.server 8000   # from the repo root, then open http://localhost:8000/kart/
```

## Tech

Plain JavaScript with [three.js](https://threejs.org) (bloom post-processing, HDR environment lighting) and [PeerJS](https://peerjs.com), both vendored in `vendor/` under the MIT license. The HDR environment maps are CC0 images from [Poly Haven](https://polyhaven.com), via [pmndrs/assets](https://github.com/pmndrs/assets). There's no build step. Tracks are generated from a seed, so every player builds the same course. The go-karts are built in code (`kart/src/kartmodel.js`), each one merged into three draw calls so big races stay smooth. The engine, crash and jump sounds are CC0 sounds by [Kenney](https://kenney.nl) from the Racing Starter Kit; see `kart/assets/LICENSE.txt`. The music and the other sound effects are synthesized in code.
