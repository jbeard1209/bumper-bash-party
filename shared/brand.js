// Front-end branding shared by the hub and every game's boot screen.
// Classic script (not a module) so it can run before anything else on the page:
//   <script src="../shared/brand.js"></script>  ->  window.BRAND
// Every logo, colour and tip here is original to this project.
(function () {
  const G = {
    kart: {
      title: 'Bumper Bash Party', lines: ['BUMPER BASH', 'PARTY'], kicker: 'Kart party',
      tagline: 'Grab the star. Hold the star. Don’t lose the star.',
      accent: '#ff3d6e', a: ['#fff3a8', '#ffb627'], b: ['#ff7aa2', '#ff3d6e'], ink: '#3a0d2e',
      tips: [
        'Whoever holds the star scores. Everyone else is hunting them.',
        'Ram the star holder from behind to knock the star loose.',
        'Behind on points? You get boosts. The leader’s crown slows them down.',
        'Action Zaps the star holder when they’re just ahead, otherwise it Dashes.',
        'Hop the low red-and-white walls. Dash straight through the tall towers.',
        'Press jump again in mid-air to flip. Land it for a speed boost.',
      ],
    },
    boxfire: {
      title: 'Boxfire', lines: ['BOX', 'FIRE'], kicker: 'Arena shooter',
      tagline: 'Aim down sights. Hold the angle. Out-play everyone.',
      accent: '#ff922b', a: ['#ffe066', '#ffb703'], b: ['#ff922b', '#ff3d00'], ink: '#1b1030',
      tips: [
        ['Hold Z or X to lean around a corner and peek without stepping out.', 'Peek round a corner before you step out. Whoever is seen first loses.'],
        ['Sprinting is loud. Walk, or crouch with C, to sneak up on someone.', 'Sprinting is loud. Walk, or crouch, to sneak up on someone.'],
        'Launch pads throw you across the map. Aim while you fly.',
        ['Press E to dash out of trouble, then turn and fight.', 'Dash out of trouble, then turn and fight.'],
        'Reload behind cover, not in the open.',
        'Bot Siege: team up and survive 10 waves together.',
        ['Press Q to aim or scope (tap or hold). Headshots hit harder.', 'Aim or scope before you shoot. Headshots hit harder.'],
      ],
    },
    'turbo-goal': {
      title: 'Turbo Goal', lines: ['TURBO', 'GOAL'], kicker: 'Rocket-car soccer',
      tagline: 'Rocket cars. Giant ball. Pure chaos.',
      accent: '#2f8cff', a: ['#bfe3ff', '#2f8cff'], b: ['#ffd166', '#ff7a1a'], ink: '#071433',
      tips: [
        'Jump twice to flip into the ball for a power shot.',
        'Drive over the glowing pads on the floor to refill boost.',
        'Hit a rival at full speed to demolish them.',
        'You can drive up the curved walls. Use them to line up shots.',
        ['Ball cam (F) keeps the ball in view. Turn it off to aim your car.', 'Ball cam keeps the ball in view. Turn it off to aim your car.'],
        'The team that’s behind gets extra boost and hits harder.',
      ],
    },
    shardfall: {
      title: 'Bolt Brawl', lines: ['BOLT', 'BRAWL'], kicker: 'Robot arena brawler',
      tagline: 'Pick a robot. Seven ways to win. Thirteen arenas.',
      accent: '#a45cff', a: ['#ffe9a8', '#ffb627'], b: ['#d7b8ff', '#a45cff'], ink: '#1b1440',
      tips: [
        ['Dodge (Shift with a mouse) slips through attacks. Use it, then punish.', 'Dodge slips through attacks. Use it, then punish.'],
        ['Your super charges as you land hits. With a mouse, Space fires it and F auto-shoots the nearest enemy.', 'Your super charges as you land hits. Fire it when it is full.'],
        'Shard Rush: your team wins by holding 10 shards for 15 seconds.',
        'Strike Ball: attack kicks the ball, your super is a power kick through walls.',
        'Heroes menu: tap a robot to see its health, damage, range and speed.',
        'Bushes hide you from enemies who aren’t close.',
        'Out of combat for a moment? You heal. Back off, then come back in.',
      ],
    },
    throwdown: {
      title: 'Throwdown', lines: ['THROW', 'DOWN'], kicker: 'Fight night',
      tagline: 'Your own punches and kicks, recorded on your phone.',
      accent: '#ff2e4d', a: ['#ffffff', '#ffd1d8'], b: ['#ff6a7f', '#ff2e4d'], ink: '#1a0710',
      tips: [
        'Press punch again right after a punch lands: jab, cross, hook, uppercut.',
        'Duck under punches and head kicks. Uppercuts and leg kicks still catch you.',
        'Blocking drains your guard bar. Let it empty and you’re dizzy.',
        'Hit them while they wind up for a 40% counter bonus.',
        'Behind? Your Surge bar fills faster. Full bar: press Surge to hit harder and heal.',
        'The front kick pushes them away. Use it when you’re pinned on the ropes.',
      ],
    },
    'wobble-rush': {
      title: 'Wobble Rush', lines: ['WOBBLE', 'RUSH'], kicker: 'Obstacle-course party',
      tagline: 'Run, dive and wobble your way to the crown.',
      accent: '#ff5fa2', a: ['#ffffff', '#ffd6ea'], b: ['#ffe066', '#ffb627'], ink: '#4a0d33',
      tips: [
        ['Dive (Shift or F) for a burst of speed. It gets you under the high bar too.', 'Dive for a burst of speed. It gets you under the high bar too.'],
        'Some doors are fake. Watch which ones the others get through.',
        'On vanishing tiles, keep moving. Tiles fall a moment after you step on them.',
        'Tail Grab: hold a tail when time runs out to stay in.',
        'Beat Bounce: orange tiles count 1, 2, 3 with the music and drop on 4. Hop off before the drop.',
        'Egg Heist: dive into an enemy carrier to steal their egg. Golden eggs count 3.',
        'Behind on points? You get a speed boost and start at the front.',
      ],
    },
    crown: {
      title: 'Crown Snatch', lines: ['CROWN', 'SNATCH'], kicker: 'Strategy party',
      tagline: 'Take ground. Reach a king. Hold its side for five seconds.',
      accent: '#ffc83d', a: ['#fff7d6', '#ffc83d'], b: ['#ffb3c1', '#ff4d6d'], ink: '#24124a',
      tips: [
        'You never move a piece. Pick a card, pick a square you own, and the piece does its job.',
        'Squares your pieces walk over turn your colour and stay that way. You can only drop on your own colour.',
        'Enemy pieces on your ground stripe it. Hold them off, or after 3 seconds it flips to them.',
        'No drops near an enemy king: your fighters have to walk the last five squares.',
        'A fighter beside an enemy king for 5 seconds takes it. A black flag means fighters are close; red means the clock is running.',
        'A fighter of yours standing right next to an attacker pauses your king\u2019s countdown.',
        'Every card is in your hand. The only one you can\u2019t play is the one you just played.',
        'Press and drag on a square to choose which way a piece faces. Facing is half the game.',
        ['Click your own piece to turn it for 1 energy.', 'Tap your own piece to turn it for 1 energy.'],
        'Every piece shows its health. Look at the Cards table to see exactly what beats it.',
        'Energy charges twice as fast in the last minute. Gold wells you hold charge it faster too.',
      ],
    },
    longshot: {
      title: 'Long Shot', lines: ['LONG', 'SHOT'], kicker: 'Daily trivia launch',
      tagline: 'Name the thing nobody else will.',
      accent: '#ff4f9a', a: ['#ffffff', '#bfe6ff'], b: ['#ffe066', '#ff4f9a'], ink: '#140c34',
      tips: [
        'Obvious answers barely leave the pad. Rare ones send you into orbit.',
        'A wrong answer only costs time. Keep guessing until the clock runs out.',
        'Small typos are fixed for you, but a real word is judged as you typed it.',
        'Everyone gets the same 7 prompts in Today’s launch. Compare scores with friends.',
        'Endless: three fuel cells. A miss costs one, a Moonshot gives one back.',
        'Pass and play: whoever is last gets 5 extra seconds on every turn.',
      ],
    },
    tbc: {
      title: 'TBC Study', lines: ['TBC', 'STUDY'], kicker: 'Study game',
      tagline: 'Know your model cold.',
      accent: '#3d8bff', a: ['#ffffff', '#bcd8ff'], b: ['#ffe27a', '#3d8bff'], ink: '#071233',
      tips: [
        'Learn mode asks the cards you miss again a few questions later.',
        'Typed answers forgive typos, units and short forms: NPV, 12%, C$1.2bn.',
        'Your decks never leave this device. Back them up from Decks.',
        'Pitch Q&A: say the number, where it lives in the model, and why you chose it.',
      ],
    },
    popoff: {
      title: 'Pop Off', lines: ['POP', 'OFF!'], kicker: 'Word party',
      tagline: 'Name it before your balloon pops.',
      accent: '#ff5fa2', a: ['#fff3a8', '#ffd43b'], b: ['#ffc2e2', '#ff5fa2'], ink: '#2a0d3e',
      tips: [
        'The number on the balloon is your time. Answer and it flies to the next player.',
        'Each answer counts once per topic. Everything already said is listed under the balloon.',
        'Small typos are fixed for you. Random guesses are not.',
        'Rare answers bank bonus seconds for your next turn. Deep cuts earn +3s.',
        'The topic switches every 2 answers, so stay sharp.',
        'Turns get shorter in steps. The box at the top right says when the next step comes.',
        'On your last heart you get 2 extra seconds every turn.',
      ],
    },
  };
  const ids = Object.keys(G);
  // Which game is this page? The first folder in the path after the site root.
  function current() {
    const parts = location.pathname.split('/').filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) if (G[parts[i]]) return parts[i];
    return null;
  }
  // Logo HTML: two stacked words, each with its own gradient. Styled by shared/frontend.css (.fe-logo).
  function logo(id, cls) {
    const g = G[id]; if (!g) return '';
    const v = `--a1:${g.a[0]};--a2:${g.a[1]};--b1:${g.b[0]};--b2:${g.b[1]};--ink:${g.ink}`;
    return `<div class="fe-logo ${cls || ''}" style="${v}" aria-label="${g.title}">` +
      `<span class="l1" data-t="${g.lines[0]}">${g.lines[0]}</span>` +
      `<span class="l2" data-t="${g.lines[1]}">${g.lines[1]}</span></div>`;
  }
  // Shrink a logo so it never runs off the right edge (long names on phones).
  // Uses the untransformed width plus a little for the slant.
  function fit(el, margin) {
    if (!el) return;
    el.style.fontSize = '';
    const left = el.parentElement.getBoundingClientRect().left, w = el.offsetWidth * 1.16, room = innerWidth - left - (margin || 18);
    if (w > room) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * room / w).toFixed(1) + 'px';
  }
  window.BRAND = { games: G, ids, current, logo, fit };
})();
