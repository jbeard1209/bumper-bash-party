# Long Shot

Daily trivia launch. Each prompt asks you to name something in a category ("Name a bird").
You have 25 seconds; wrong answers only cost time. The rarer your answer, the more points,
and every point lifts your rocket 10 km. A perfect 7-prompt launch reaches 7,000 km.

## Modes
- **Today's launch**: 7 prompts seeded by the local date, the same for everyone all day (#1 = 1 Jan 2026). The first finished run each day is saved; replays don't change it.
- **Sunday special** (from 20 Dec 2026): Sunday's launch takes all 7 prompts from one topic; the topics take turns in `TOPICS` order (keep that order fixed, or past Sundays change). Saturday's card teases it; the calendar marks Sundays; badge "Sunday best".
- **Compare with a friend**: the daily share text now ends its first line with your name. Paste a friend's shared result (button on the daily results and on Stats) to see both climbs side by side, prompt by prompt, with who won each and by how many km. Share texts only carry squares and points, so nothing is spoiled; if you haven't played that launch yet the prompts stay hidden and a button starts it.
- **Calendar of past launches**: Stats shows one month at a time with ◀ ▶ back to launch #1 (January 2026). Tap a day you missed to play it (it doesn't touch your streak).
- **Quick launch**: pick a topic (src/topics.js, every prompt in exactly one) or Mixed, then 7 prompts from it. Pass & play and online rooms have the same topic picker.
- **Endless climb**: 3 fuel cells. A miss, pass or timeout costs one; a Moonshot gives one back.
- **Pass & play**: 2-8 players on one device take turns on the same prompts. Whoever is last gets +5 s on their turn.
- **Play online**: 2-8 players on their own devices (PeerJS via `shared/netkit.js`, `src/net.js`). The host picks 7 prompts; everyone plays them at once, checks their own answers and sends each result, so every screen shows a live race. Rematch or back to the room lobby when all are done; joins are refused mid-game. No appeals online or in pass & play. Test with a local PeerServer and `window.LS_PEER_OPTS`.

## Options and extras
- **Hard mode** (title chip, Quick picker, Pass & play, online host): Liftoff-tier answers don't count. Never in Today's launch.
- **Steal mode** (Pass & play, online): an answer counts once per prompt; later players get "Taken". Online, the host keeps the first claim on each answer.
- **Daily duel** (online topic list, "Today's launch"): everyone plays today's 7 prompts. With Hard and Steal off it counts as your daily if you haven't played it.
- **Badges** (`src/badges.js`): switched off Dec 19 (no reward hooks). Still recorded in `stats.badges`, never shown; set `SHOW_BADGES` in main.js to bring them back.

## Tiers
Liftoff 10 · Trick Shot 15 (the "clever" pick lots of people reach for) · Cloud Nine 30 · Stratosphere 60 · Orbit 85 · Moonshot 100.

## Files
- `src/bank1.js`..`bank11.js`: the prompts (151). Format is documented at the top of `bank1.js`. Only ever **append** prompts in `src/bank.js` (the daily seed depends on the order), and when you do, add a `[first date, new size]` line to `DAILY_POOL` in `main.js` so past launches stay the same.
- `src/alias.js`: everyday phrasings that count as a listed answer ("running" = Athletics) and extra known-wrong answers with reasons.
- `src/appeal.js`: end-of-game appeals. An unlisted answer that Wikipedia names and describes as the right kind of thing wins +40. Closed lists (every capital, every element...) have no appeals.
- Tier 5 and 6 gems must not repeat an answer earlier in the same prompt: the first copy wins and keeps its lower tier.
- `src/match.js`: answer matching (normalising, strip words, wrong-answer reasons, typo rules, "a kind of X").
- `test/match.test.mjs`: real typos that must be fixed and junk that must be rejected. Run `node longshot/test/match.test.mjs`.
- `data/words.txt`: common English words (from the wordfreq project's English list, CC BY-SA 4.0). A typed real word is judged as typed, never "corrected" into a different answer.

## Matching extras
- `strip` words ending in the prompt ("maple tree"), `^word` entries strip a leading word: lake/sea/river/mountain/island/desert/moon accept "Lake Superior", "Sea of Japan", "Mount Everest" (PRE in bank.js). Video games ignore a sequel number ("GTA 5").
- `P.names` (people prompts): a unique first name or surname alone counts. `P.ofHead` (groupname): "a murder of crows" counts as "murder".

## Typo rules
0 edits up to 3 letters, 1 for 4-7, 2 for 8+, and never more than a quarter of the word. The first letter must match
(or the first two are swapped). In words of 5 letters or fewer a substituted letter must be a QWERTY neighbour.
If the input is as close to two different entries, nothing is guessed. A single common English word is never corrected.

Everything here (names, tiers, theme, question bank) is original to this project.
