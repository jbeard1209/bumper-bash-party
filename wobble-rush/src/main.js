// Wobble Rush: menus, the game loop, the HUD and online glue.
import { syncName, setSharedName } from '../../shared/profile.js';
import { makeEdgeMarkers } from '../../shared/markers.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { Renderer, isTouch } from './render.js';
import { initInput, readPlayer, keyPressed, endFrame, padPressed, releasePointer, lastDevice, padCount, padIndexFor } from './input.js';
import { ControlsPanel } from '../../shared/controls.js';
import { continueKey } from '../../shared/continuekey.js';
import { comfortControls, rumble, onLeave, applyHudScale } from '../../shared/feel.js';
import { makeResGovernor } from '../../shared/perf.js';
import { awardsHTML, best, recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { makeSpectator, runFor } from '../../shared/spectate.js';
import { rankAll, placeText } from '../../shared/rank.js';
import { makeRecorder, openLastGames } from '../../shared/lastgames.js';
import { Show, PHASE_T } from './game.js';
import { World, mkPlayer } from './sim.js';
import { buildRound, ROUNDS, SIDES } from './rounds.js';
import { COURSE_IDS } from './courses.js';
import { canGhost, GhostRec, GhostPlay, loadGhost, saveGhost, fitGhost } from './bestghost.js';
import { COLORS, HATS } from './character.js';
import { initAudio, sfx, playMusic, stopMusic, vol, setVolumes, setMusicRate, beatHit } from './audio.js';
import { makeTension } from '../../shared/tension.js';
import { Host, Client } from './net.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { SCHOOL_LESSONS, schoolDone } from './school.js';

const $ = (s) => document.querySelector(s);
const screen = $('#screen'), hud = $('#hud');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };

const BOT_NAMES = ['Gumdrop', 'Noodle', 'Pip', 'Jellybean', 'Waffles', 'Mochi', 'Bubbles', 'Sprinkle', 'Taffy', 'Biscuit', 'Pudding', 'Zippy', 'Marsh', 'Tofu'];
const prof = [
  Object.assign({ name: 'Player 1', color: 0, hat: 1 }, store('wr_p1') || {}),
  Object.assign({ name: 'Player 2', color: 1, hat: 2 }, store('wr_p2') || {}),
];
// phones and tablets get a compact round card, so the flyover of the course stays visible
if (isTouch) document.body.classList.add('wr-touch');
const ctlPanel = new ControlsPanel(isTouch ? { top: 62, right: 12 } : { bottom: 14, right: 14 });
const cfg = Object.assign({ bots: 6, skill: 'normal', show: 'party', round: 'sprint', teamUp: false, vote: true, two: false, quality: isTouch ? 'low' : 'high' }, store('wr_cfg') || {});
delete cfg.duo; // old key (Team up used to be the default): two players start as Rivals now
prof[0].name = syncName(prof[0].name);
const saveAll = () => { setSharedName(prof[0].name); store('wr_p1', prof[0]); store('wr_p2', prof[1]); store('wr_cfg', cfg); };

const R = new Renderer($('#game'), { quality: cfg.quality, hdriBase: window.WR_HDRI || '../vendor/hdri/' });
initInput(R.canvas);

const app = { mode: 'menu', show: null, net: null, me: 'host', locals: [], views: [], paused: false, lobby: null, sendT: 0, lastPhase: null, msgs: [], spect: [0, 0] };
window.__wr = app; window.__wrR = R; window.__wrPhaseT = PHASE_T;
// "Watch bots": a whole show played by CPUs, with a free camera, speed and skip
const spec = makeSpectator({
  game: 'wobble-rush',
  targets: () => (app.watch && app.show ? app.show.world.players.filter((p) => !p.out && !p.hidden).map((p) => ({ id: p.id, name: p.name, color: '#' + COLORS[(p.color || 0) % 12][1].toString(16).padStart(6, '0') })) : []),
  autoName: () => (app.watchCam && app.watchCam.p ? app.watchCam.p.name : ''),
});
const WATCH_ROWS = [['← / →', 'follow a player'], ['A', 'auto camera'], ['1 2 3 4', 'speed'], ['K', 'skip to the champion'], ['P / Esc', 'pause']];

// ---------------- menu lobby scene ----------------
function startLobby(players) {
  const W = new World();
  const Rd = buildRound('lobby', 7, W);
  W.players = players.map((p, i) => { const s = Rd.spawns[i % Rd.spawns.length]; return mkPlayer(Object.assign({ x: s.x, y: s.y, z: s.z, yaw: s.yaw }, p)); });
  for (const p of W.players) p.wander = { t: Math.random() * 2, a: Math.random() * 6 };
  app.lobby = { W, R: Rd, t: 0 };
  R.buildRound(Rd, W); R.syncPlayers(W.players);
}
function lobbyPlayers() {
  const list = [{ id: 0, name: prof[0].name, color: prof[0].color, hat: prof[0].hat }];
  if (cfg.two) list.push({ id: 1, name: prof[1].name, color: prof[1].color, hat: prof[1].hat });
  if (app.net && app.net.kind === 'host') for (const c of app.net.host.clients.values()) if (c.id !== null) list.push({ id: c.id, name: c.name, color: c.color, hat: c.hat });
  if (app.net && app.net.kind === 'client' && app.net.lobby) return app.net.lobby.map((r) => ({ id: r.id, name: r.name, color: r.color, hat: r.hat }));
  const n = Math.max(0, Math.min(8, 10 - list.length)) ? 4 : 0;
  for (let i = 0; i < n; i++) list.push({ id: 100 + i, name: '', color: (i * 5 + 3) % 12, hat: (i * 3 + 4) % HATS.length });
  return list;
}
function refreshLobby() { startLobby(lobbyPlayers()); }
function tickLobby(dt) {
  const L = app.lobby; if (!L) return;
  L.t += dt;
  for (const p of L.W.players) {
    const w = p.wander; w.t -= dt;
    if (w.t < 0) { w.t = 0.8 + Math.random() * 2.2; w.a = Math.random() * 6.28; w.go = Math.random() < 0.6; if (Math.random() < 0.35) w.j = 0.12; if (Math.random() < 0.1) w.d = 0.1; }
    const r = Math.hypot(p.x, p.z); let a = w.a; if (r > 6) a = Math.atan2(-p.x, -p.z);
    p.input.mx = w.go ? Math.sin(a) * 0.6 : 0; p.input.mz = w.go ? Math.cos(a) * 0.6 : 0;
    w.j = (w.j || 0) - dt; w.d = (w.d || 0) - dt; p.input.jump = w.j > 0; p.input.dive = w.d > 0;
    if (p.y < -6) Object.assign(p, { x: 0, y: 6, z: 0, vx: 0, vy: 0, vz: 0 });
  }
  L.W.step(dt);
  L.W.events.length = 0;
}

// ---------------- screens ----------------
let shownKey = '';
function show(html) {
  // animate the panel in only when we move to a different screen, not on every re-render
  const key = (html.match(/<h2>(.*?)<\/h2>/) || [, html.slice(0, 40)])[1];
  const enter = key !== shownKey || screen.classList.contains('hidden'); shownKey = key;
  screen.innerHTML = html; screen.classList.remove('hidden', 'overlay'); screen.classList.toggle('enter', enter); bindButtons();
  releasePointer(); // any menu or results screen gives the mouse back
}
function hideScreen() { screen.innerHTML = ''; screen.classList.add('hidden'); screen.classList.remove('overlay'); }
function bindButtons() {
  screen.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { initAudio(); sfx('click'); GO[b.dataset.go](b); if (app.mode === 'menu') playMusic('menu'); }));
}
const logo = `<div class="logo"><span class="w1">WOBBLE</span><span class="w2">RUSH</span></div>`;

const GO = {
  title() { stopTutor(); app.mode = 'menu'; marks.update([]); ctlPanel.show(false); leaveNet(); document.body.classList.remove('ingame', 'wr-play'); hud.classList.add('hidden'); if (!app.lobby) refreshLobby();
    const B = window.BRAND;
    show(B ? `<div class="fe-title" style="--acc:${B.games['wobble-rush'].accent}">
      <div class="fe-tl">
        <div class="fe-kick">Obstacle-course party</div>
        ${B.logo('wobble-rush')}
        <div class="fe-tagline">Run, dive and wobble your way to the crown.</div>
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" data-go="local">Play<small>1–10 PLAYERS</small></button>
          <button class="fe-item" data-go="online">Play online<small>ROOM CODE</small></button>
          ${tutorSeen('wobble-rush') ? '' : '<button class="fe-item" data-go="tutorial">Tutorial<small>NEW? START HERE · 1 MIN</small></button>'}
          <div class="fe-pair${tutorSeen('wobble-rush') ? ' three' : ''}">${tutorSeen('wobble-rush') ? '<button class="fe-item" data-go="tutorial">Tutorial</button>' : ''}<button class="fe-item" data-go="howto">How to play</button><button class="fe-item" data-go="settings">Settings</button></div>
        </div>
      </div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><button class="fe-back" data-go="lastgames" style="font:inherit;font-weight:900;border:0;cursor:pointer">Last 5 games</button><span class="fe-sp"></span><span class="fe-keys"><kbd>WASD</kbd> move <kbd>Space</kbd> jump <kbd>Shift</kbd> dive <kbd>Q</kbd><kbd>E</kbd> camera</span></div>
    </div>` : `<div class="title">${logo}
      <div class="tag">A wobbly obstacle-course party for 1 to 10 players</div>
      ${welcomeHTML()}
      <div class="menu">
        <button class="btn big primary" data-go="local">Play</button>
        <button class="btn big" data-go="online">Play online</button>
        <button class="btn" data-go="tutorial">🎓 Tutorial</button>
        <button class="btn" data-go="howto">How to play</button>
        <button class="btn ghost" data-go="settings">Settings</button>
        <button class="btn ghost" data-go="lastgames">Last 5 games</button>
      </div></div>`); },
  lastgames() { openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch }); },
  local() { app.net = null; renderSetup(); },
  online() {
    show(`<div class="panel narrow">${logo}<h2>Play online</h2>
      <p class="muted">One person hosts and shares the room code. Works across phones, tablets and computers.</p>
      <div class="row"><button class="btn primary big" data-go="host">Host a room</button></div>
      <div class="join"><input id="code" maxlength="5" placeholder="CODE" autocomplete="off" /><button class="btn big" data-go="join">Join</button></div>
      <div id="neterr" class="err"></div>
      <button class="btn ghost" data-go="title">Back</button></div>`);
    const c = $('#code'); c.addEventListener('input', () => { c.value = c.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    c.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); GO.join(); } }); // Return joins, like the Join button
  },
  async host() {
    $('#neterr').textContent = 'Opening a room…';
    const host = new Host({
      onJoin: (c) => {
        const used = new Set([0, 1, ...[...host.clients.values()].map((x) => x.id).filter((x) => x !== null)]);
        let id = 2; while (used.has(id)) id++;
        c.id = id; c.color = c.loadout && c.loadout.color !== undefined ? c.loadout.color % 12 : id % 12; c.hat = c.loadout ? (c.loadout.hat || 0) % HATS.length : 0;
        // keep everyone easy to tell apart: unique colors and names
        const others = [prof[0], ...(cfg.two ? [prof[1]] : []), ...[...host.clients.values()].filter((x) => x !== c && x.id !== null)];
        while (others.some((o) => o.color === c.color)) c.color = (c.color + 5) % 12;
        // a default "Player N" name that clashes becomes the next free "Player N", not "Player 1 2"
        const base = /^Player \d+$/.test(c.name) ? 'Player' : c.name;
        let nm = c.name, k = 2; while (others.some((o) => o.name === nm)) nm = `${base} ${k++}`; c.name = nm;
        sfx('qualify'); toast(`${c.name} joined`); refreshLobby(); renderSetup(); sendLobby();
      },
      onLeave: (c) => { toast(`${c.name} left`); if (app.mode === 'menu') { refreshLobby(); renderSetup(); sendLobby(); } else { const p = app.show && app.show.world.players.find((x) => x.owner === c.conn.peer); if (p) { p.owner = 'host'; p.local = true; p.brain = makeBotFor(p); p.name += ' (bot)'; } } },
      onData: (c, d) => { if (d.t === 'st' && app.show) { if (d.r !== undefined && d.r !== app.show.roundNo) return; if (d.n && c.lastSt && d.n <= c.lastSt) return; if (d.n) c.lastSt = d.n; app.show.applyGuestState(c.conn.peer, d.a, d.rt); } },
    });
    try { const code = await host.start(); app.net = { kind: 'host', host, code }; app.me = 'host'; renderSetup(); }
    catch (e) { $('#neterr').textContent = e.message; }
  },
  async join() {
    const code = $('#code').value; if (code.length < 4) { $('#neterr').textContent = 'Type the room code first.'; return; }
    $('#neterr').textContent = 'Connecting…';
    const client = new Client({ onMessage: onNet, onClose: () => { if (app.net && app.net.kind === 'client') { toast('Disconnected from the host'); GO.title(); } } });
    try {
      await client.join(code, prof[0].name, { color: prof[0].color, hat: prof[0].hat });
      app.net = { kind: 'client', client, code: code.toUpperCase() }; app.me = client.peer.id; cfg.two = false;
      show(`<div class="panel narrow">${logo}<h2>Room ${esc(code.toUpperCase())}</h2><p class="muted">You're in! Waiting for the host to start…</p><div id="roomlist" class="roomlist"></div><button class="btn ghost" data-go="title">Leave</button></div>`);
    } catch (e) { $('#neterr').textContent = e.message; }
  },
  start() { saveAll(); startShow(); },
  tutorial() { startTutorial(); },
  howto() {
    show(`<div class="panel">${logo}<h2>How to play</h2>
      <div class="row" style="justify-content:center;margin:0 0 10px"><button class="btn primary" data-go="tutorial">▶ Play the 1-minute tutorial</button></div>
      <div class="howsteps">
        <div><b>1 · Get through</b>Every round is a short obstacle game: a race, a survival floor, tail tag, a team egg hunt or the final tower.</div>
        <div><b>2 · Jump and dive</b>Jump over gaps and low bars. Dive to go faster, slide under high bars and knock people over.</div>
        <div><b>3 · Win the show</b>Place well to score points. The final tower decides the champion and is worth double.</div>
      </div>
      <div class="cols"><div>
        <h3>Controls</h3>
        ${isTouch ? `<table class="keys">
          <tr><td>Move</td><td>Left thumb, anywhere on the left side</td></tr>
          <tr><td>Jump</td><td><b>JUMP</b> button</td></tr>
          <tr><td>Dive</td><td><b>DIVE</b> button</td></tr>
          <tr><td>Camera</td><td>Drag on the right side</td></tr>
          <tr><td>Controller</td><td>Left stick · <b>A</b> / ✕ jump · <b>X</b> / ▢ dive · right stick</td></tr>
        </table>` : `<table class="keys">
          <tr><td>Move</td><td><kbd>WASD</kbd> or <kbd>Arrows</kbd> · left stick</td></tr>
          <tr><td>Jump</td><td><kbd>Space</kbd> · <b>A</b> / ✕</td></tr>
          <tr><td>Dive</td><td><kbd>Shift</kbd> or <kbd>F</kbd> · <b>X</b> / ▢</td></tr>
          <tr><td>Camera</td><td>Mouse (click to lock) · <kbd>Q</kbd> <kbd>E</kbd> · right stick</td></tr>
          <tr><td>2 players, 1 keyboard</td><td>P1: <kbd>WASD</kbd> <kbd>Space</kbd> <kbd>Shift</kbd> · P2: <kbd>Arrows</kbd> <kbd>Enter</kbd> <kbd>.</kbd></td></tr>
        </table>`}
        <p class="muted">Dive gives a burst of speed, slides you under high bars, and knocks people over. Tap Jump right after a dive to hop back up.</p>
      </div><div>
        <h3>The show</h3>
        <p><b>Races</b>: reach the finish. <b>Survival</b>: don't fall (in <b>Beat Bounce</b> tiles that light up orange count 1, 2, 3 with the music and drop on 4). <b>Tail Grab</b>: hold a tail when time runs out. <b>Egg Heist</b>: two teams carry eggs to their nest; dive on carriers to steal, golden eggs count 3. <b>The Final</b>: first to grab the crown on top of the tower.</p>
        <p><b>Party Points</b>: 6 rounds. Place well to score points. After rounds 3, 4 and 5 the lowest totals are cut, so about half make the final, where the last one standing wins. <b>Knockout</b>: miss the cut in any round and you're out.</p>
        <p><b>Catch-up</b>: whoever is behind gets a speed boost and starts at the front. The leader wears a crown that slows them a little, and the final is worth double.</p>
      </div></div>
      <button class="btn primary" data-go="title">Got it</button></div>`);
  },
  settings() {
    show(`<div class="panel narrow">${logo}<h2>Settings</h2>
      <label class="slider">Music <input type="range" id="s-music" min="0" max="1" step="0.05" value="${vol.music}"></label>
      <label class="slider">Sound effects <input type="range" id="s-sfx" min="0" max="1" step="0.05" value="${vol.sfx}"></label>
      <div class="seg" id="s-q"><span>Graphics</span>${['low', 'high'].map((q) => `<button class="${cfg.quality === q ? 'on' : ''}" data-q="${q}">${q === 'low' ? 'Fast' : 'Pretty'}</button>`).join('')}</div>
      <p class="muted small">Graphics changes apply after reloading the page.</p>
      <div id="comfort"></div>
      <button class="btn primary" data-go="${app.mode === 'game' ? 'resume' : 'title'}">Done</button></div>`);
    $('#comfort').replaceWith(comfortControls());
    $('#s-music').oninput = (e) => { vol.music = +e.target.value; setVolumes(); };
    $('#s-sfx').oninput = (e) => { vol.sfx = +e.target.value; setVolumes(); sfx('jump'); };
    screen.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { cfg.quality = b.dataset.q; saveAll(); screen.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x === b)); });
  },
  resume() { app.paused = false; hideScreen(); if (app.watch) spec.hideBar(false); if (app.tut && app.tut.t) app.tut.t.show(true); },
  restart() { if (app.net) return; app.paused = false; hideScreen(); if (app.tut) startTutorial(); else startShow(); },
  leave() { if (app.show) logEnd(app.show, true); app.paused = false; app.watch = false; spec.stop(); document.body.classList.remove('wr-watch'); playMusic('menu'); if (app.net && app.net.kind === 'host') app.net.host.send({ t: 'menu' }); app.show = null; GO.title(); refreshLobby(); },
  rematch() { if (app.net && app.net.kind === 'client') return; startShow(); },
  next() { if (app.show && app.show.authority) advance(); },
};

// One Round: any round on its own (it plays as a final: last one standing / first over the line)
const PICKABLE = ['sprint', 'doors', 'tilt', 'hammer', 'gates', 'wreck', 'flipper', ...COURSE_IDS, 'hex', 'spin', 'boulder', 'yard', 'twister', 'beat', 'tails', 'eggs', 'summit'];
// personal best race times, per round, on this device
const bests = store('wr_best') || {};
function bestLine(id) { return ROUNDS[id].type === 'race' || id === 'summit' ? (bests[id] ? `Your best: ${bests[id].toFixed(1)} s.` : 'No best time yet.') : ''; }
function renderSetup() {
  app.mode = 'menu'; if (R.bestW) R.setBest(null); marks.update([]); ctlPanel.show(false);
  const host = app.net && app.net.kind === 'host';
  const humans = cfg.watch && !host ? 0 : 1 + (cfg.two ? 1 : 0) + (host ? [...app.net.host.clients.values()].filter((c) => c.id !== null).length : 0);
  const maxBots = Math.max(0, 10 - humans);
  if (cfg.bots > maxBots) cfg.bots = maxBots;
  const hex = (k) => '#' + COLORS[k % COLORS.length][1].toString(16).padStart(6, '0');
  const row = (l, h) => `<div class="gs-row"><span class="gs-l">${l}</span>${h}</div>`;
  const sg = (attr, items) => `<div class="gs-seg">${items.map(([v, label, on, title]) => `<button class="gs-opt${on ? ' on' : ''}" data-${attr}="${v}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`).join('')}</div>`;
  const card = (i) => {
    const p = prof[i];
    return `<div class="gs-card" data-i="${i}" style="--c:${hex(p.color)}">
      <div class="gs-p" style="--c:${hex(p.color)};background:none;box-shadow:none;padding:0"><input class="gs-in pname" data-i="${i}" maxlength="12" value="${esc(p.name)}" aria-label="Player ${i + 1} name">${i === 1 ? '<button class="gs-opt" data-rm="1" aria-label="Remove player 2">✕</button>' : ''}</div>
      <div class="gs-row"><span class="gs-l">Colour</span><div class="gs-seg">${COLORS.map(([n, c], k) => `<button class="gs-opt sw${p.color === k ? ' on' : ''}" title="${n}" aria-label="${n}" style="--sw:#${c.toString(16).padStart(6, '0')}" data-c="${k}" data-i="${i}"></button>`).join('')}</div></div>
      <div class="gs-row"><span class="gs-l">Hat</span><div class="gs-seg"><button class="gs-opt" data-h="-1" data-i="${i}" aria-label="Previous hat">◀</button><span class="gs-opt" style="cursor:default;min-width:120px">${HATS[p.hat]}</span><button class="gs-opt" data-h="1" data-i="${i}" aria-label="Next hat">▶</button></div></div>
      <p class="gs-tip">${i === 0 ? (cfg.two ? 'WASD · Space · Shift' : isTouch ? 'Touch controls' : 'WASD/Arrows · Space · Shift') : 'Arrows · Return · .'}${padCount() ? ' · or gamepad' : ''}</p>
    </div>`;
  };
  const guests = host ? [...app.net.host.clients.values()].filter((c) => c.id !== null) : [];
  const watch = cfg.watch && !host;
  const showName = { party: 'Party Points', knockout: 'Knockout', single: ROUNDS[cfg.round] ? ROUNDS[cfg.round].name : 'One Round' }[cfg.show];
  const sb = screen.querySelector('.gs-body'), y = sb ? sb.scrollTop : 0;
  show(`<div class="gs" style="--acc:${window.BRAND ? window.BRAND.games['wobble-rush'].accent : '#ff5fa2'}">
    <header class="gs-head"><h2>${host ? 'Online room' : 'Show setup'}</h2>${host ? `<p class="gs-sub">Code <b>${app.net.code}</b></p>` : ''}</header>
    <div class="gs-body">
      ${host ? `<section class="gs-sec"><h3>Room</h3><div class="roomcode">ROOM <b>${app.net.code}</b></div><p class="gs-tip">Friends open Wobble Rush → Play online → type the code.${guests.length ? ' Joined: ' + guests.map((c) => esc(c.name)).join(', ') : ''}</p></section>` : ''}
      <section class="gs-sec"><h3>Show</h3>
        ${host ? '' : row('Who plays', sg('watch', [['0', 'You + CPUs', !cfg.watch], ['1', '👀 Watch CPUs', cfg.watch]]))}
        ${watch ? '<p class="gs-tip">CPUs only: watch them play the whole show, then see who gets crowned. Speed it up or skip to the champion.</p>' : ''}
        ${row('Show', sg('show', [['party', 'Party Points', cfg.show === 'party'], ['knockout', 'Knockout', cfg.show === 'knockout'], ['single', 'One Round', cfg.show === 'single']]))}
        ${cfg.show === 'single' ? row('Round', sg('round', PICKABLE.map((id) => [id, `${ROUNDS[id].icon} ${esc(ROUNDS[id].name)}`, cfg.round === id, ROUNDS[id].desc]))) : ''}
        <p class="gs-tip">${cfg.show === 'single' ? `Play just ${esc(ROUNDS[cfg.round].name)}: practise it, or settle a rematch. ${bestLine(cfg.round)}` : cfg.show === 'party' ? '6 rounds. Score points by placing. The lowest totals are cut after rounds 3, 4 and 5, then the last one standing in the final wins the show.' : 'Miss the cut and you are out. Last one standing in the final wins.'}</p>
        ${row('CPU players', sg('botn', Array.from({ length: maxBots + 1 }, (_, n) => [n, String(n), n === cfg.bots])))}
        ${row('CPU skill', sg('skill', ['chill', 'normal', 'sharp'].map((k) => [k, k[0].toUpperCase() + k.slice(1), cfg.skill === k])))}
        ${cfg.show === 'party' && humans === 2 ? `${row('You two', sg('duo', [['1', 'Team up 🤝', cfg.teamUp], ['0', 'Rivals ⚔️', !cfg.teamUp]]))}<p class="gs-tip">${cfg.teamUp ? 'You two are one team: you both score the better of your two results, get cut together, and win the final together.' : 'Every player for themselves.'}</p>` : ''}
        ${cfg.show === 'knockout' && humans + cfg.bots < 4 ? '<p class="gs-tip">Knockout needs at least 4 players, so CPU players will fill in.</p>' : ''}
      </section>
      ${watch ? '' : `<section class="gs-sec"><h3>${cfg.two ? 'Players' : 'Your wobbler'}</h3>
        <div class="gs-cards">${card(0)}${cfg.two ? card(1) : ''}</div>
        ${!cfg.two && !host ? '<div class="gs-seg" style="margin-top:8px"><button class="gs-opt" data-add="1">＋ Add player 2 (same screen, split view)</button></div>' : ''}
      </section>`}
      ${cfg.show === 'party' ? `<details class="gs-sec gs-more"${app.moreOpen ? ' open' : ''}><summary>More options</summary>
        ${row('Rounds', sg('vote', [['1', 'Vote each round', cfg.vote], ['0', 'Surprise me', !cfg.vote]]))}
      </details>` : ''}
    </div>
    <footer class="gs-foot">
      <div class="gs-sum"><b>${showName}</b> · ${watch ? '' : humans === 1 ? 'You + ' : `${humans} players + `}${cfg.bots} CPU${cfg.bots === 1 ? '' : 's'} · ${cfg.skill[0].toUpperCase() + cfg.skill.slice(1)}</div>
      <div class="gs-btns"><button class="gs-back" data-go="title">Back</button><button class="gs-go primary" data-go="start">${watch ? 'Watch the show 👀' : cfg.show === 'single' ? 'Start the round' : 'Start the show'}</button></div>
    </footer>
  </div>`);
  { const nb = screen.querySelector('.gs-body'); if (nb) nb.scrollTop = y; const md = screen.querySelector('.gs-more'); if (md) md.addEventListener('toggle', () => { app.moreOpen = md.open; }); }
  screen.querySelectorAll('.pname').forEach((el) => el.addEventListener('change', () => { prof[+el.dataset.i].name = el.value.trim().slice(0, 12) || `Player ${+el.dataset.i + 1}`; saveAll(); refreshLobby(); sendLobby(); }));
  screen.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { prof[+b.dataset.i].color = +b.dataset.c; sfx('click'); saveAll(); refreshLobby(); renderSetup(); sendLobby(); }));
  screen.querySelectorAll('[data-h]').forEach((b) => b.addEventListener('click', () => { const p = prof[+b.dataset.i]; p.hat = (p.hat + +b.dataset.h + HATS.length) % HATS.length; sfx('click'); saveAll(); refreshLobby(); renderSetup(); }));
  screen.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => { cfg.two = true; sfx('click'); saveAll(); refreshLobby(); renderSetup(); }));
  screen.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { cfg.two = false; saveAll(); refreshLobby(); renderSetup(); }));
  screen.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => { cfg.show = b.dataset.show; sfx('click'); saveAll(); renderSetup(); }));
  screen.querySelectorAll('[data-watch]').forEach((b) => b.addEventListener('click', () => { cfg.watch = b.dataset.watch === '1'; if (cfg.watch && cfg.bots < 2) cfg.bots = 6; sfx('click'); saveAll(); renderSetup(); }));
  screen.querySelectorAll('[data-duo]').forEach((b) => b.addEventListener('click', () => { cfg.teamUp = b.dataset.duo === '1'; sfx('click'); saveAll(); renderSetup(); }));
  screen.querySelectorAll('[data-vote]').forEach((b) => b.addEventListener('click', () => { cfg.vote = b.dataset.vote === '1'; sfx('click'); saveAll(); renderSetup(); }));
  screen.querySelectorAll('[data-round]').forEach((b) => b.addEventListener('click', () => { cfg.round = b.dataset.round; sfx('click'); saveAll(); renderSetup(); }));
  screen.querySelectorAll('[data-skill]').forEach((b) => b.addEventListener('click', () => { cfg.skill = b.dataset.skill; sfx('click'); saveAll(); renderSetup(); }));
  screen.querySelectorAll('[data-botn]').forEach((b) => b.addEventListener('click', () => { cfg.bots = +b.dataset.botn; sfx('click'); saveAll(); renderSetup(); }));
}

function sendLobby() {
  if (!app.net || app.net.kind !== 'host') return;
  const list = [{ id: 0, name: prof[0].name, color: prof[0].color, hat: prof[0].hat }, ...[...app.net.host.clients.values()].filter((c) => c.id !== null).map((c) => ({ id: c.id, name: c.name, color: c.color, hat: c.hat }))];
  app.net.host.send({ t: 'lobby', list });
}
function leaveNet() { if (app.net) { try { (app.net.host || app.net.client).close(); } catch (e) { /* */ } app.net = null; } app.me = 'host'; }

// ---------------- starting a show ----------------
import { makeBot } from './bots.js';
function makeBotFor(p) { return makeBot(p, cfg.skill, Math.floor(Math.random() * 1e6)); }

// ---- "Last 5 games": every real show (not the tutorial, not bots-only) is kept on this device, 5 rows a second
const glog = makeRecorder('wobble-rush', { hz: 5 });
function logStart(S) {
  if (app.watch || app.tut) { glog.cancel(); return; }
  glog.start({ show: cfg.show, skill: cfg.skill, role: app.net ? app.net.kind : 'local', me: S.roster.filter((r) => r.human && r.owner === 'host').map((r) => r.id),
    players: S.roster.map((r) => ({ id: r.id, name: r.name, bot: !r.human, team: r.team || 0 })),
    cols: ['player id', 'x in tenths of a metre', 'height in tenths of a metre', 'z in tenths of a metre', 'flags: 1 out, 2 finished, 4 has a tail, 8 on the ground, 16 carries an egg, 32 diving', 'speed x10'] });
}
const logRows = (S) => S.world.players.map((p) => [p.id, p.x * 10, p.y * 10, p.z * 10, (p.out ? 1 : 0) | (p.done ? 2 : 0) | (p.tail ? 4 : 0) | (p.ground ? 8 : 0) | (p.egg ? 16 : 0) | (p.input && p.input.dive ? 32 : 0), Math.hypot(p.vx || 0, p.vz || 0) * 10]);
const LOG_EV = new Set(['finish', 'out', 'steal', 'crown', 'eggscore', 'smash', 'whack']);
function logEnd(S, left) {
  if (!glog.on) return;
  const id = S.results ? S.results.champ : null, won = !left && app.locals.some((p) => p.id === id || (S.results && S.results.champTeam && S.results.champTeam.includes(p.id)));
  const inShow = S.roster, rk = rankAll(inShow), me = inShow.findIndex((r) => app.locals.some((p) => p.id === r.id));
  glog.finish({ left: !!left, won, champion: (S.roster.find((r) => r.id === id) || {}).name || null, rounds: S.roundNo + 1, place: me >= 0 ? rk[me].rank : null, tied: me >= 0 ? rk[me].tied : 0,
    scores: S.roster.map((r) => ({ id: r.id, pts: r.score, wins: r.wins, cut: !r.alive })) });
}
const lastGamesLine = (r) => { const R = r.result || {}; return { head: `${{ party: 'Party Points', knockout: 'Knockout', single: 'One Round' }[r.meta.show] || 'Show'} · ${(r.meta.players || []).length} players`, sub: `${R.left ? 'Left early' : R.won ? 'Champion' : R.place ? placeText(R.place, R.tied || 0) + ' on points' : 'Lost'} · ${R.rounds || 0} round${R.rounds === 1 ? '' : 's'}` }; };
// watching a kept game back: the course from above, running to the right (shared/lastgames.js draws it)
const lastGamesWatch = {
  follow: true, span: 70, grid: 10, jump: 40,
  plot: (r) => ({ id: r[0], x: r[3] / 10, y: -r[1] / 10, off: !!(r[4] & 1) }),
  hud: ({ events }) => { const rd = events.filter((e) => e.k === 'round').pop(); return rd ? `Round ${rd.n}${rd.name ? ' · ' + rd.name : ''}` : ''; },
  say: (e, meta, name) => (e.k === 'round' ? `Round ${e.n}${e.name ? ': ' + e.name : ''}` : e.k === 'finish' ? `${name(e.id)} finishes${e.rank ? ' ' + placeText(e.rank, 0, { short: true }) : ''}` : e.k === 'out' ? `${name(e.id)} is out` : e.k === 'steal' ? `${name(e.by != null ? e.by : e.id)} steals` : e.k === 'crown' ? `${name(e.id)} grabs the crown` : e.k === 'roundEnd' && e.places && e.places.length ? `${name(e.places.slice().sort((a, b) => a[1] - b[1])[0][0])} wins the round` : null),
};

function startShow() {
  stopTutor();
  initAudio();
  const roster = [];
  const usedC = new Set(), usedH = new Set();
  const add = (o) => { roster.push(o); usedC.add(o.color); usedH.add(o.hat); };
  app.watch = !!cfg.watch && !app.net;
  if (app.watch) spec.start(); else spec.stop();
  document.body.classList.toggle('wr-watch', app.watch);
  app.watchCam = null;
  if (!app.watch) add({ id: 0, name: prof[0].name, human: true, color: prof[0].color, hat: prof[0].hat, owner: 'host', slot: 0 });
  if (!app.watch && cfg.two && !(app.net && app.net.kind === 'client')) add({ id: 1, name: prof[1].name, human: true, color: prof[1].color, hat: prof[1].hat, owner: 'host', slot: 1 });
  if (app.net && app.net.kind === 'host') for (const c of app.net.host.clients.values()) if (c.id !== null) add({ id: c.id, name: c.name, human: true, color: c.color, hat: c.hat, owner: c.conn.peer });
  let bots = cfg.bots;
  if (cfg.show === 'knockout') bots = Math.max(bots, 4 - roster.length);
  if (app.watch) bots = Math.max(bots, 2);
  bots = Math.min(bots, 10 - roster.length);
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < bots; i++) {
    let c = Math.floor(Math.random() * 12); for (let k = 0; k < 12 && usedC.has(c); k++) c = (c + 5) % 12;
    let h = Math.floor(Math.random() * HATS.length); if (usedH.has(h)) h = (h + 3) % HATS.length;
    add({ id: 20 + i, name: names[i], human: false, bot: cfg.skill, color: c, hat: h, owner: 'host' });
  }
  // Team up: exactly two humans in a Party show play as one team
  const humansIn = roster.filter((r) => r.human);
  if (cfg.teamUp && cfg.show === 'party' && humansIn.length === 2) for (const r of humansIn) r.team = 1;
  app.show = new Show({ roster, mode: cfg.show === 'single' ? 'party' : cfg.show, seed: (Math.random() * 1e9) | 0, authority: true, me: 'host' });
  if (cfg.show === 'single') app.show.plan = [PICKABLE.includes(cfg.round) ? cfg.round : 'sprint'];
  if (window.__wrPlan) app.show.plan = window.__wrPlan;
  enterGame();
  logStart(app.show);
  const msg = app.show.startRound();
  onRoundStart(msg);
}

// ---------------- tutorial: Wobble School, one move per lesson card ----------------
function stopTutor() {
  const T = app.tut; app.tut = null;
  document.body.classList.remove('wr-tut');
  if (T && T.t) T.t.stop('quit');
}
function startTutorial() {
  stopTutor(); initAudio(); leaveNet();
  app.watch = false; spec.stop(); document.body.classList.remove('wr-watch'); app.watchCam = null;
  const T = app.tut = { did: {}, t: null };
  app.show = new Show({ roster: [{ id: 0, name: prof[0].name, human: true, color: prof[0].color, hat: prof[0].hat, owner: 'host', slot: 0 }], mode: 'party', seed: 1, authority: true, me: 'host' });
  app.show.plan = ['school'];
  const S = app.show;
  enterGame();
  onRoundStart(S.startRound());
  S.setPhase('count'); // no intro card: the lesson cards do the talking
  const kb = (k) => `<kbd>${k}</kbd>`;
  const fell = 'Fell in the goo? You pop back at the last flag';
  const words = {
    move: { say: { touch: 'Drag the left side to run', keys: `Run with ${kb('W')}${kb('A')}${kb('S')}${kb('D')}` }, sub: 'Head for the gap up ahead' },
    jump: { say: { touch: 'Tap JUMP to clear the gap', keys: `Press ${kb('Space')} to jump the gap` }, sub: 'Keep running while you jump', point: { touch: '#t-jump' }, help: fell, helpAfter: 9 },
    dive: { say: { touch: 'Tap DIVE to slide under the bar', keys: `Press ${kb('Shift')} to dive under the bar` }, sub: 'A dive is also a burst of speed', point: { touch: '#t-dive' }, help: 'Run at the bar and dive just before it', helpAfter: 9 },
    spin: { say: 'Jump over the spinning bars', sub: 'Low bars: jump. High bars: dive.', help: 'Jump when a bar is one step away', helpAfter: 12 },
    finish: { say: 'Run through the finish arch', sub: 'In a race, first through wins the round', ok: 'Finished!', hold: 1.4 },
  };
  const steps = SCHOOL_LESSONS.map((id) => ({
    id, ...words[id],
    point: words[id].point && isTouch ? words[id].point.touch : null,
    check: () => app.tut === T && !!T.did[id],
    paused: () => app.tut !== T || app.paused || S.phase === 'intro' || S.phase === 'count',
  }));
  document.body.classList.add('wr-tut');
  T.t = new Tutor({ game: 'wobble-rush', accent: '#ff5fa2', dock: 'top', steps, onEnd: (why) => {
    if (app.tut !== T) return;
    app.tut = null; document.body.classList.remove('wr-tut');
    app.paused = false; app.show = null; playMusic('menu');
    GO.title(); refreshLobby();
    if (why === 'done') showTutorialDone();
  } });
  T.t.start();
}
function showTutorialDone() {
  show(`<div class="panel tutdone">${tutorEndHTML({ title: 'You can wobble!', icon: '👑', points: [
    ['🎪', '<b>A show is 6 short rounds.</b> A card names each round’s goal.'],
    ['🏁', '<b>Place well to score.</b> The lowest scores are cut after rounds 3, 4 and 5.'],
    ['👑', '<b>The final decides it:</b> last one standing wins the show.'],
    ['💥', '<b>Dive into people</b> to knock them over.'],
  ], buttons: [['Play a show', 'data-go="local"', 'btn primary'], ['Again', 'data-go="tutorial"', 'btn'], ['All the rules', 'data-go="howto"', 'btn'], ['Menu', 'data-go="title"', 'btn ghost']] })}</div>`);
}

// always-visible controls card (bottom right of each player's view; top right under Pause on touch)
const WR_CTL = {
  solo: { keys: [['W A S D / Arrows', 'move'], ['Space', 'jump'], ['Shift', 'dive'], ['Mouse / Q E', 'camera'], ['1 2 3 4', 'emote'], ['Esc / P', 'pause']],
    pad: [['L stick', 'move'], ['A', 'jump'], ['X / B', 'dive'], ['R stick', 'camera'], ['Y', 'emote'], ['Start', 'pause']],
    touch: [['Left thumb', 'move'], ['JUMP', 'jump'], ['DIVE', 'dive'], ['Drag right', 'look']] },
  p1: { keys: [['W A S D', 'move'], ['Space', 'jump'], ['Shift / F', 'dive'], ['Q E', 'camera'], ['1 2 3 4', 'emote']],
    pad: [['L stick', 'move'], ['A', 'jump'], ['X / B', 'dive'], ['R stick', 'camera']] },
  p2: { keys: [['Arrows', 'move'], ['Return', 'jump'], ['. / R-Shift', 'dive'], [", / '", 'camera'], ['7 8 9 0', 'emote']],
    pad: [['L stick', 'move'], ['A', 'jump'], ['X / B', 'dive'], ['R stick', 'camera']] },
};
function setControlsPanel() {
  const n = app.locals.length;
  if (app.watch) { ctlPanel.set([{ label: 'Watching', rows: { keys: WATCH_ROWS, touch: [['◀ ▶', 'follow a player'], ['Auto', 'auto camera'], ['1x to 8x', 'speed'], ['Skip', 'skip to the champion']] } }]); return; }
  if (n < 2) { ctlPanel.set([{ rows: WR_CTL.solo }]); return; }
  ctlPanel.set(app.locals.map((p, i) => ({
    label: p.name || 'Player ' + (i + 1),
    color: '#' + COLORS[p.color % 12][1].toString(16).padStart(6, '0'),
    rows: i ? WR_CTL.p2 : WR_CTL.p1,
    device: padIndexFor(i, n) != null ? 'auto' : 'keys',
    rect: { x: i / n, y: 0, w: 1 / n, h: 1 },
  })));
}

function enterGame() {
  app.mode = 'game'; app.lobby = null; app.paused = false;
  document.body.classList.add('ingame');
  hideScreen(); hud.classList.remove('hidden');
}

function onRoundStart(msg) {
  const S = app.show;
  glog.event('round', { n: S.roundNo + 1, name: S.R ? S.R.name : '', type: S.R ? S.R.type : '' });
  hideScreen(); app.paused = false;
  $('#hud-feed').innerHTML = '';
  R.buildRound(S.R, S.world);
  R.syncPlayers(S.world.players);
  if (app.net && app.net.kind === 'host') app.net.host.send(Object.assign({}, msg, { roster: S.roster.map((r) => ({ id: r.id, name: r.name, human: r.human, color: r.color, hat: r.hat, owner: r.owner })) }));
  // local humans (max 2)
  app.locals = S.world.players.filter((p) => p.local && p.human).sort((a, b) => (a.slot || 0) - (b.slot || 0)).slice(0, 2);
  if (!app.locals.length) app.locals = [];
  const nViews = Math.max(1, app.locals.length);
  app.views = [];
  for (let i = 0; i < nViews; i++) app.views.push({ x: 0, y: 0, z: 0, yaw: 0, pitch: S.R.cam.pitch, dist: S.R.cam.dist, fov: 62, shake: 0, user: 0, target: app.locals[i] || null });
  app.lastPhase = null; app.spect = [0, 0];
  // your best run on this course, replayed as a golden ghost, and a recorder for this run
  app.rec = null; app.best = null; app.bestT = 0; R.setBest(null); app.otShown = false;
  if (canGhost(S.R) && app.locals.length && !app.watch && !app.tut) {
    app.rec = app.locals.map(() => new GhostRec(S.R));
    const g = loadGhost(S.R.id), fit = fitGhost(g, S.R);
    if (fit) { app.best = new GhostPlay(fit, g.t, { color: g.c, hat: g.h }); app.bestT = g.t; R.setBest(app.best.p); }
  }
  if (!app.tut) showIntro();
  setControlsPanel(); ctlPanel.show(true);
  // Beat Bounce plays its own beat (from the round clock), so the regular soundtrack stops
  if (S.R.beatAt) stopMusic(); else playMusic(S.R.type, S.roundNo);
  app.lastBeat = null;
  renderHudFrame();
}

// ---------------- network: guest side ----------------
const HOST_RULED = new Set(['finish', 'out', 'crown', 'steal', 'eggpick', 'eggsteal', 'eggnest', 'eggraid']);
function onNet(d) {
  if (d.t === 'lobby') { app.net.lobby = d.list; const el = $('#roomlist'); if (el) el.innerHTML = d.list.map((p) => `<div class="gname" style="--c:#${COLORS[p.color % 12][1].toString(16).padStart(6, '0')}">${esc(p.name)}</div>`).join(''); refreshLobby(); return; }
  if (d.t === 'round') {
    if (!app.show || d.no === 0) app.show = new Show({ roster: d.roster, mode: d.mode, seed: 1, authority: false, me: app.me });
    if (d.roster) for (const r of d.roster) if (!app.show.roster.find((x) => x.id === r.id)) app.show.roster.push(Object.assign({ score: 0, alive: true, wins: 0 }, r));
    app.show.applyRound(d);
    enterGame(); onRoundStart(d); return;
  }
  if (!app.show) return;
  if (d.t === 's') {
    // the fast channel is unordered: an older snapshot that turns up late is dropped
    // ...and so is one from another round (the new round's message comes on the reliable channel)
    if (d.r !== undefined && d.r !== app.show.roundNo) return;
    if (d.n && app.net.lastSnap && d.n <= app.net.lastSnap) return;
    if (d.n) app.net.lastSnap = d.n;
    app.show.applySnapshot(d);
    if (d.E) netEvents(d.E); // (older hosts sent events inside the snapshot)
    return;
  }
  if (d.t === 'ev') { netEvents(d.E || []); return; }
  if (d.t === 'res') { app.show.applyResults(d.r); return; }
  if (d.t === 'champ') { app.show.phase = 'champion'; showChampion(); return; }
  if (d.t === 'menu') { app.show = null; playMusic('menu'); GO.title(); }
}

// a guest makes its own players' physics events (jump, land...) itself; rule events only come from the host
function netEvents(E) { for (const e of E) if (HOST_RULED.has(e.type) || !app.locals.some((p) => p.id === e.id)) handleEvent(e, true); }

// ---------------- the loop ----------------
let lastT = performance.now(), acc = 0;
const STEP = 1 / 60;
// Safari's frame times jitter around 16.7 ms (16.2, 17.1...), so a plain accumulator lands on
// 0 steps one frame and 2 the next: the game stutters at a steady "60 fps". Snap the
// accumulator to a whole number of steps when it's close, so a 60 Hz screen gets exactly one
// step per frame. Over many frames the jitter averages out. (Same fix as Bolt Brawl.)
function snapAcc(a) {
  const n = Math.round(a / STEP);
  return n >= 1 && Math.abs(a - n * STEP) < STEP * 0.3 ? n * STEP + 1e-9 : a;
}
function frame(now) {
  requestAnimationFrame(frame);
  resGov.tick(now);
  if (window.__wrManual) { lastT = now; return; }
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (app.mode === 'menu') {
    tickLobby(dt);
    R.update(dt, { world: app.lobby && app.lobby.W, R: app.lobby && app.lobby.R, phase: 'menu' }, { tags: false });
    const t = now / 1000;
    R.render([{ x: 0, y: 0, z: 0, yaw: t * 0.12, pitch: 0.32, dist: 13, fov: 52, shake: 0 }]);
    endFrame(); return;
  }
  const S = app.show;
  if (!S) { endFrame(); return; }
  if (keyPressed('Escape') || keyPressed('KeyP') || padPressed(9)) togglePause();
  // emotes: P1 keys 1-4 (or Y on a pad), P2 keys 7-0
  if (!app.paused) app.locals.forEach((p, i) => {
    const keys = app.locals.length > 1 && i === 1 ? ['Digit7', 'Digit8', 'Digit9', 'Digit0'] : ['Digit1', 'Digit2', 'Digit3', 'Digit4'];
    let e = keys.findIndex((k) => keyPressed(k)) + 1;
    if (!e && i === 0 && padPressed(3)) e = ((p.emote || 0) % 4) + 1;
    if (e) { p.emote = e; p.emoteT = 2.4; }
  });
  if (app.watch && spec.skipping && !app.paused) {
    // skip to the champion: run the show as fast as this device allows
    const S0 = app.show;
    runFor(30, () => {
      if (app.show !== S0) return true;
      if (S0.phase === 'results' && S0.results && S0.results.last) { advance(); return true; }
      if (S0.phase === 'champion') return true;
      stepGame(STEP);
      return false;
    });
    if (app.show !== S0 || S0.phase === 'champion') spec.skipping = false;
  } else if (!app.paused || (app.net)) {
    acc = app.watch ? acc + dt * spec.speed : snapAcc(acc + dt);
    let n = 0;
    while (acc >= STEP && n < 4 * (app.watch ? spec.speed : 1)) { stepGame(STEP); acc -= STEP; n++; }
    if (n === 4) acc = 0;
  }
  R.update(dt, S);
  updateCameras(dt);
  R.render(app.views.map((v) => v));
  renderHudFrame(dt);
  endFrame();
}

function stepGame(dt) {
  const S = app.show;
  // local human input → world-space movement relative to each player's camera
  app.locals.forEach((p, i) => {
    const raw = readPlayer(i, app.locals.length);
    const v = app.views[i]; if (!v) return;
    v.user += raw.lookX; v.pitchAdj = Math.max(-0.25, Math.min(0.5, (v.pitchAdj || 0) + raw.lookY));
    const yaw = v.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -Math.cos(yaw), rz = Math.sin(yaw);
    const canMove = S.phase === 'play' || S.phase === 'over';
    p.input.mx = canMove ? raw.x * rx + raw.y * fx : 0; p.input.mz = canMove ? raw.x * rz + raw.y * fz : 0;
    p.input.jump = canMove && raw.jump; p.input.dive = canMove && raw.dive;
    v.raw = raw;
  });
  const before = S.phase;
  S.tick(dt);
  if (S.phase === 'play') glog.tick(dt, () => logRows(S));
  // tutorial: note each lesson's move the moment it is done (the player may be moved afterwards)
  if (app.tut) for (const id of SCHOOL_LESSONS) if (!app.tut.did[id] && schoolDone(id, app.locals[0])) app.tut.did[id] = true;
  if (app.rec && S.phase === 'play') app.locals.forEach((p, i) => { if (!p.done && !p.ghost) app.rec[i].add(S.world.t, p); });
  // level when the clock ran out: say so once (host and guests both see the flag)
  if (S.overtime && !app.otShown && S.phase === 'play') { app.otShown = true; sfx('qualify'); app.views.forEach((v, i) => viewMsg(i, 'OVERTIME!', 'good', 2.4)); feed(S.R.type === 'team' ? '⏱ Level! Next score wins' : '⏱ Time is up: last one standing wins'); }
  if (app.best) app.best.at(S.phase === 'play' || S.phase === 'over' ? S.world.t : 0);
  for (const e of S.world.events) { handleEvent(e, false); if (S.authority && app.net && ['finish', 'out', 'smash', 'thud', 'steal', 'crown', 'splash', 'whack', 'boing', 'tile', 'jump', 'eggpick', 'eggsteal', 'eggnest', 'eggraid'].includes(e.type)) S.netEvents.push({ type: e.type, id: e.id, x: +e.x.toFixed(1), y: +e.y.toFixed(1), z: +e.z.toFixed(1), rank: e.rank, from: e.from, side: e.side, gold: e.gold }); }
  S.world.events.length = 0;
  // the tile you're standing on starts to shake: rattle, so you hear it even when not looking down
  if (!S.R.beatAt) for (const p of app.locals) { const g = p.ground; if (g && g.glow && g.glow(S.world.t) > 0 && S.world.t - (g.rattleT ?? -9) > 1.5) { g.rattleT = S.world.t; sfx('rattle'); } }
  // Beat Bounce: one drum-machine step per beat while the round runs
  if (S.R.beatAt && (S.phase === 'play' || S.phase === 'over')) {
    const b = S.R.beatAt(S.world.t);
    if (b.bt >= 0 && b.n !== app.lastBeat) { if (app.lastBeat !== null && b.n - app.lastBeat < 3) beatHit(b.n, S.R.beatKind(b.n), b.bpm); app.lastBeat = b.n; }
  }
  if (S.phase !== before || app.lastPhase !== S.phase) onPhase(S.phase);
  // network
  app.sendT -= dt;
  if (app.net && app.sendT <= 0) {
    app.sendT = 0.05;
    app.netSeq = (app.netSeq || 0) + 1;
    if (app.net.kind === 'host') {
      // positions go on the fast (lossy) channel; rule events (finish, out, steals...) must arrive, so they go reliable
      const snap = S.snapshot(); snap.n = app.netSeq; snap.r = S.roundNo;
      const E = snap.E; delete snap.E;
      if (E && E.length) app.net.host.send({ t: 'ev', E });
      app.net.host.sendFast(snap);
    } else app.net.client.sendFast({ t: 'st', a: S.ownState(), rt: +S.world.t.toFixed(3), n: app.netSeq, r: S.roundNo });
  }
  if (S.authority && S.phase === 'results' && S.phaseT >= PHASE_T.results && !S.results.last) advance();
}

function advance() {
  const S = app.show;
  if (!S || !S.results || S.phase === 'vote') return;
  if (S.results.last) { S.phase = 'champion'; if (app.net && app.net.kind === 'host') app.net.host.send({ t: 'champ' }); showChampion(); return; }
  const opts = cfg.vote && !app.watch && S.mode === 'party' && S.authority && S.phase !== 'vote' ? S.voteOptions(S.roundNo + 1) : null;
  if (opts && opts.length > 1) { startVote(S, opts); return; }
  const msg = S.next();
  onRoundStart(msg);
}

// ---------------- round voting ----------------
// Between rounds everyone picks the next round from three that fit the show's plan. Local players
// vote with 1 2 3 (player 2: 7 8 9) or a click, CPUs vote at random, most votes wins (ties: random).
function startVote(S, opts) {
  S.phase = 'vote';
  const votes = new Map();
  const humans = app.locals.map((p) => p.id);
  for (const p of S.world.players) if (!p.human && S.roster.some((r) => r.id === p.id && r.alive)) votes.set(p.id, Math.floor(Math.random() * opts.length));
  let left = 10, done = false;
  const tally = () => opts.map((_, i) => [...votes.values()].filter((v) => v === i).length);
  const draw = () => {
    const t = tally();
    show(`<div class="panel vote"><h2>Vote for the next round</h2><p class="muted">${humans.length > 1 ? 'Player 1: 1 2 3 · Player 2: 7 8 9 · or click' : isTouch ? 'Tap one' : 'Press 1 2 3 or click'} · <b>${left}</b> s</p>
      <div class="vopts">${opts.map((id, i) => { const Rd = ROUNDS[id]; const mine = humans.filter((h) => votes.get(h) === i).map((h) => (S.roster.find((r) => r.id === h) || {}).name);
        return `<button class="vopt ${mine.length ? 'mine' : ''}" data-vote-i="${i}"><span class="vk">${i + 1}</span><span class="vicon">${Rd.icon}</span><b>${esc(Rd.name)}</b><small>${esc(Rd.desc)}</small><span class="vcount">${'●'.repeat(t[i])}</span>${mine.length ? `<em>${mine.map(esc).join(' & ')}</em>` : ''}</button>`; }).join('')}</div></div>`);
    screen.querySelectorAll('[data-vote-i]').forEach((b) => b.addEventListener('click', () => cast(humans[0], +b.dataset.voteI)));
  };
  const cast = (id, i) => { if (done || id === undefined || i >= opts.length) return; votes.set(id, i); sfx('click'); draw(); if (humans.every((h) => votes.has(h))) setTimeout(finish, 900); };
  const onKey = (e) => {
    const k1 = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code), k2 = ['Digit7', 'Digit8', 'Digit9'].indexOf(e.code);
    if (k1 >= 0) cast(humans[0], k1); else if (k2 >= 0 && humans[1] !== undefined) cast(humans[1], k2);
  };
  addEventListener('keydown', onKey);
  const timer = setInterval(() => { left--; if (left <= 0) finish(); else { const el = screen.querySelector('.vote b'); if (el) el.textContent = left; } }, 1000);
  function finish() {
    if (done) return; done = true; clearInterval(timer); removeEventListener('keydown', onKey);
    if (app.show !== S) return;
    // humans decide (a CPU vote only breaks a tie between them)
    const t = opts.map((_, i) => [...votes].reduce((n, [id, v]) => n + (v === i ? (humans.includes(id) ? 100 : 1) : 0), 0)), top = Math.max(...t), win = t.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
    S.plan[S.roundNo + 1] = opts[win[Math.floor(Math.random() * win.length)]];
    S.phase = 'results';
    const msg = S.next();
    onRoundStart(msg);
  }
  window.__wrVote = { opts, cast, finish, votes };
  draw();
  if (!humans.length) setTimeout(finish, 3000); // everyone local is out: the CPUs pick quickly
}

function onPhase(ph) {
  const S = app.show; app.lastPhase = ph;
  if (ph === 'count') { hideIntro(); countdown(); }
  if (ph === 'play') { bigText('GO!', 'go'); sfx('go'); }
  if (ph === 'over') {
    if (S.authority && app.net && app.net.kind === 'host') app.net.host.send({ t: 'res', r: S.results });
    const R0 = S.R;
    if (!app.tut) for (const p of app.locals) {
      const q = p.qualified;
      const cutNow = S.results && S.results.cut && S.results.cut.includes(p.id);
      const label = R0.type === 'final' || S.lastRound ? (q ? 'CHAMPION!' : 'SO CLOSE!') : cutNow ? 'ELIMINATED' : q ? 'QUALIFIED!' : S.mode === 'knockout' ? 'ELIMINATED' : 'ROUND OVER';
      viewMsg(app.locals.indexOf(p), label, q ? 'good' : 'bad');
      sfx(q ? 'qualify' : 'out');
    }
    if (!app.locals.length) bigText('ROUND OVER', 'go');
  }
  if (ph === 'results' && !app.tut) showResults();
}

// ---------------- events → sound, particles, messages ----------------
function nearness(e) {
  let best = 0;
  for (const v of app.views) { const d = Math.hypot(e.x - v.x, e.y - v.y, e.z - v.z); best = Math.max(best, Math.max(0, 1 - d / 40)); }
  return best;
}
// rumble the controller (or phone) of local player number `i`
function buzz(i, strength, ms) {
  const n = app.locals.length;
  if (i === 0 && isTouch && lastDevice === 'touch') rumble(strength, ms, 'touch');
  const pi = padIndexFor(i, n); if (pi != null) rumble(strength, ms, pi);
}
function handleEvent(e, remote) {
  const S = app.show; if (!S) return;
  if (LOG_EV.has(e.type)) glog.event(e.type, { id: e.id, by: e.by, rank: e.rank });
  const near = nearness(e);
  const p = S.world.players.find((q) => q.id === e.id);
  const mine = app.locals.findIndex((q) => q.id === e.id);
  switch (e.type) {
    case 'jump': if (mine >= 0 || near > 0.6) sfx('jump', mine >= 0 ? 1 : near * 0.4); if (mine >= 0 || near > 0.3) R.fx.puff(e.x, e.y + 0.05, e.z, 4, 0xffffff, 1.6, 0.35, 0.3); break;
    case 'land': sfx('land', mine >= 0 ? 1 : near * 0.4); R.fx.puff(e.x, e.y + 0.05, e.z, 8, 0xffffff, 2.8, 0.45, 0.3); break;
    case 'dive': sfx('dive', mine >= 0 ? 1 : near * 0.5); break;
    case 'flop': sfx('flop', near); R.fx.puff(e.x, e.y + 0.1, e.z, 10, 0xffffff, 3, 0.5, 0.4); break;
    case 'boing': sfx('boing', near); R.fx.puff(e.x, e.y + 0.6, e.z, 8, 0xfff2a8, 4, 0.35, 1); break;
    case 'whack': sfx('whack', near); R.fx.puff(e.x, e.y + 0.8, e.z, 12, 0xffffff, 5, 0.5, 1.2); if (mine >= 0) { app.views[mine].shake = 0.35; buzz(mine, 0.6, 140); } break;
    case 'bonk': sfx('bonk', near); if (mine >= 0) buzz(mine, 0.3, 60); break;
    case 'smash': sfx('smash', near); R.fx.confetti(e.x, e.y + 1.5, e.z + 0.5, 30, 0.6); R.fx.puff(e.x, e.y + 1, e.z, 14, 0xffffff, 5, 0.7, 1); break;
    case 'thud': sfx('thud', near); break;
    case 'splash': { S.splats = S.splats || {}; S.splats[e.id] = (S.splats[e.id] || 0) + 1; sfx('splash', mine >= 0 ? 1 : near); const gy = S.R.id === 'hex' ? -27 : -7; R.fx.puff(e.x, gy + 0.3, e.z, 22, S.R.theme.goo, 5, 0.9, 3); if (mine >= 0) { viewMsg(mine, 'SPLAT!', 'bad', 0.9); buzz(mine, 0.8, 220); } break; }
    case 'tile': sfx('tile', near * 0.6); break;
    case 'respawn': if (mine >= 0) sfx('respawn'); R.fx.puff(e.x, e.y + 0.5, e.z, 12, 0xffffff, 2, 0.6, 1); break;
    case 'finish':
      R.fx.confetti(e.x, e.y + 1, e.z, mine >= 0 ? 160 : 50);
      if (mine >= 0 && app.tut) { sfx('qualify'); buzz(mine, 0.45, 120); }
      else if (mine >= 0) {
        sfx('qualify'); buzz(mine, 0.45, 120);
        const id = S.R.id, tm = S.world.t, old = bests[id];
        const pb = !old || tm < old - 0.05;
        if (pb) { bests[id] = tm; store('wr_best', bests); }
        // keep this run as the ghost to race next time if it beats the stored one
        const rec = app.rec && app.rec[mine];
        if (rec && p && (!app.bestT || tm < app.bestT - 0.05)) { if (saveGhost(id, rec.done(tm, p, p))) app.bestT = tm; app.rec[mine] = null; }
        viewMsg(mine, `${ordinal(e.rank)}! ${tm.toFixed(1)} s${pb ? (old ? ' · NEW BEST' : '') : ` · best ${old.toFixed(1)}`}`, 'good', 2.2);
      } else sfx('boing', near * 0.5);
      if (!app.tut) feed(`${p ? p.name : '?'} finished ${ordinal(e.rank)}`);
      break;
    case 'ghostrun': if (mine >= 0) { sfx('respawn'); viewMsg(mine, '👻 GHOST RUN!', 'ghost', 1.6); } R.fx.puff(e.x, e.y + 0.8, e.z, 14, 0xcfeeff, 2, 0.7, 1.2); break;
    case 'ghostlap': if (mine >= 0) { R.fx.puff(e.x, e.y + 1, e.z, 20, 0xcfeeff, 3, 0.8, 1.5); viewMsg(mine, `👻 Ghost lap ${e.tm.toFixed(1)} s`, 'ghost', 1.8); } break;
    case 'out': sfx('out', mine >= 0 ? 1 : 0.25); feed(`${p ? p.name : '?'} is out`); if (mine >= 0) { viewMsg(mine, 'OUT!', 'bad'); buzz(mine, 1, 300); } break;
    case 'steal': {
      sfx('steal', Math.max(0.3, near)); R.fx.puff(e.x, e.y + 1, e.z, 14, 0xff8a3d, 4, 0.5, 1.5);
      const from = S.world.players.find((q) => q.id === e.from);
      if (mine >= 0) { viewMsg(mine, 'GOT A TAIL!', 'good', 1.2); buzz(mine, 0.5, 90); }
      const vi = app.locals.findIndex((q) => q.id === e.from); if (vi >= 0) { viewMsg(vi, 'TAIL STOLEN!', 'bad', 1.2); sfx('lost'); buzz(vi, 0.8, 180); }
      feed(`${p ? p.name : '?'} stole ${from ? from.name : 'a'}'s tail`);
      break;
    }
    case 'eggpick': sfx('boing', Math.max(0.3, near)); if (mine >= 0) { viewMsg(mine, e.gold ? 'GOLDEN EGG! +3' : 'GOT AN EGG! Take it home', 'good', 1.4); buzz(mine, 0.3, 60); } break;
    case 'eggsteal': {
      sfx('steal', Math.max(0.3, near)); R.fx.puff(e.x, e.y + 1.5, e.z, 14, 0xfff1d6, 4, 0.5, 1.5);
      const from = S.world.players.find((q) => q.id === e.from);
      if (mine >= 0) { viewMsg(mine, 'STOLE AN EGG!', 'good', 1.2); buzz(mine, 0.5, 90); }
      const vi = app.locals.findIndex((q) => q.id === e.from); if (vi >= 0) { viewMsg(vi, 'EGG STOLEN!', 'bad', 1.2); sfx('lost'); buzz(vi, 0.8, 180); }
      feed(`${p ? p.name : '?'} stole ${from ? from.name : 'an'}'s egg`);
      break;
    }
    case 'eggraid': sfx('steal', Math.max(0.3, near)); if (mine >= 0) viewMsg(mine, 'RAIDED THEIR NEST!', 'good', 1.2); feed(`${p ? p.name : '?'} raided ${SIDES[e.side] ? SIDES[e.side].name : 'the'} nest`); break;
    case 'eggnest': {
      const sd = SIDES[e.side] || SIDES[0];
      if (remote && p) p.eggs = (p.eggs || 0) + (e.gold ? 3 : 1); // guests keep the per-player tally for the HUD
      sfx('qualify', Math.max(0.35, near)); R.fx.confetti(e.x, e.y + 1.5, e.z, mine >= 0 ? 90 : 40);
      if (mine >= 0) { viewMsg(mine, `${e.gold ? '+3' : '+1'} FOR ${sd.name.toUpperCase()}!`, 'good', 1.4); buzz(mine, 0.4, 90); }
      feed(`${p ? p.name : '?'} scored ${e.gold ? 'a golden egg' : 'an egg'} for ${sd.name}`);
      break;
    }
    case 'crown': {
      sfx('crown'); R.fx.confetti(e.x, e.y + 2, e.z, 250, 1.4); feed(`${p ? p.name : '?'} grabbed the crown!`);
      if (mine >= 0) { const tm = S.world.t; if (!bests.summit || tm < bests.summit - 0.05) { bests.summit = tm; store('wr_best', bests); } }
      break;
    }
  }
}
const ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

// ---------------- cameras ----------------
function updateCameras(dt) {
  const S = app.show; if (!S) return;
  const Rd = S.R, W = S.world;
  app.views.forEach((v, i) => {
    v.shake = Math.max(0, v.shake - dt * 1.5);
    if (S.phase === 'intro') {
      const k = Math.min(1, S.phaseT / PHASE_T.intro), e = k * k * (3 - 2 * k);
      if (Rd.arena) { v.x = 0; v.y = 0; v.z = 0; v.yaw = -1.2 + e * 1.2; v.dist = 34 - e * 18; v.pitch = 0.9 - e * 0.35; }
      else if (Rd.id === 'summit') { v.x = 0; v.y = 22 * (1 - e); v.z = 0; v.yaw = 2.5 * (1 - e) + 3.14; v.dist = 30 - e * 8; v.pitch = 0.5 - e * 0.2; }
      else { const fz = (Rd.finishZ || 60) + 6; v.x = 0; v.y = 3 * (1 - e); v.z = fz * (1 - e); v.yaw = 0; v.dist = 24 - e * 14; v.pitch = 0.75 - e * 0.4; }
      if (k >= 1 || S.phase !== 'intro') v.snap = true;
      return;
    }
    // who are we looking at?
    let p = v.target;
    if (app.watch) p = watchSubject(W, Rd);
    if (!p || p.out || (p.done && Rd.type !== 'race')) {
      const alive = W.players.filter((q) => !q.out && !q.hidden);
      if (alive.length) {
        const raw = v.raw; if (raw && raw.jump && !v.prevJump) app.spect[i] = (app.spect[i] + 1) % alive.length;
        v.prevJump = raw && raw.jump;
        p = alive[app.spect[i] % alive.length];
      }
    }
    if (!p) return;
    let baseYaw = 0;
    if (Rd.id === 'summit') baseYaw = Math.atan2(-p.x, -p.z) + 0.75; // outside the tower, looking in and along the climb
    const tYaw = baseYaw + v.user;
    if (v.snap) { v.yaw = tYaw; v.snap = false; }
    let d = tYaw - v.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    v.yaw += d * Math.min(1, dt * (Rd.id === 'summit' ? 3 : 12));
    const k = Math.min(1, dt * 8), ky = Math.min(1, dt * 4);
    v.x += (p.x - v.x) * k; v.z += (p.z - v.z) * k; v.y += (p.y - v.y) * ky;
    v.dist += ((Rd.cam.dist) - v.dist) * Math.min(1, dt * 3);
    // watching: look down from higher at the start, so a start gate or rail can't block the view
    v.pitch += ((Rd.cam.pitch + (v.pitchAdj || 0) + (app.watch && S.phase === 'count' ? 0.35 : 0)) - v.pitch) * Math.min(1, dt * 6);
    v.fov = 62 + Math.min(8, Math.max(0, Math.hypot(p.vx, p.vz) - 8) * 1.5);
  });
}

// Watching CPUs: follow the picked player, or (auto) the race leader / a different player every 8 s
function watchSubject(W, Rd) {
  const alive = W.players.filter((q) => !q.out && !q.hidden && !(q.done && Rd.type === 'race'));
  const id = spec.focusId();
  if (id != null) { const q = W.players.find((x) => x.id === id); if (q && !q.hidden) return q; }
  const c = app.watchCam || (app.watchCam = { p: null, t: 0 });
  const now = performance.now();
  if (!alive.length) return c.p;
  if (Rd.type === 'race' && Rd.finishZ) {
    const lead = alive.reduce((a, b) => (b.z > a.z ? b : a));
    if (!c.p || c.p !== lead && (now > c.t || !alive.includes(c.p))) { c.p = lead; c.t = now + 2500; }
  } else if (!c.p || !alive.includes(c.p) || now > c.t) {
    const others = alive.filter((q) => q !== c.p);
    c.p = others.length ? others[Math.floor(Math.random() * others.length)] : alive[0]; c.t = now + 8000;
  }
  return c.p;
}

// ---------------- edge markers ----------------
// Tail Grab: if you have no tail, off-screen tail holders get an arrow badge on your half of the screen.
const marks = makeEdgeMarkers();
function edgeMarks(S) {
  const items = [];
  if (S && S.R && S.R.type === 'tag' && S.phase === 'play' && R.cam) {
    const n = app.views.length, vw = innerWidth / n;
    app.views.forEach((v, i) => {
      const me = v.target, cam = R.cam[i];
      if (!me || me.tail || me.out || !cam) return;
      for (const p of S.world.players) {
        if (!p.tail || p === me || p.out) continue;
        const c = COLORS[(p.color || 0) % COLORS.length][1];
        const ndc = cam.position.clone().set(p.x, p.y + 1, p.z).project(cam);
        items.push({ key: i + ':' + p.id, ndc, icon: '🦊', color: '#' + c.toString(16).padStart(6, '0'), urgent: false, rect: { x: i * vw, y: 0, w: vw, h: innerHeight } });
      }
    });
  }
  marks.update(items);
}

// your own way along a race course: a bar from start to finish with a notch per checkpoint
function courseBar(Rd, p) {
  const end = Rd.finishZ || 100, f = (z) => Math.max(0, Math.min(1, z / end));
  const cps = (Rd.checkpoints || []).filter((c) => c.i > 0);
  const got = cps.filter((c) => (p.cp || 0) >= c.i).length;
  const ticks = cps.map((c) => `<i class="${(p.cp || 0) >= c.i ? 'on' : ''}" style="left:${(f(c.z) * 100).toFixed(1)}%"></i>`).join('');
  const label = cps.length ? `Checkpoints ${got} / ${cps.length}` : 'Course';
  return `<div class="course"><div class="trk"><b style="width:${(f(p.z) * 100).toFixed(1)}%"></b>${ticks}<em>🏁</em></div><small>${label}</small></div>`;
}

// ---------------- HUD ----------------
function renderHudFrame() {
  const S = app.show; if (!S || !S.R) return;
  edgeMarks(S);
  const Rd = S.R, W = S.world;
  const playing = S.phase === 'play'; if (document.body.classList.contains('wr-play') !== playing) document.body.classList.toggle('wr-play', playing);
  const intro = S.phase === 'intro'; if (document.body.classList.contains('wr-intro') !== intro) document.body.classList.toggle('wr-intro', intro);
  const tl = S.timeLeft;
  const mm = Math.floor(tl / 60), ss = Math.floor(tl % 60);
  const showTimer = S.phase === 'play' && Rd.type !== 'lobby' && !app.tut;
  const roundTag = app.tut ? 'Tutorial' : S.totalRounds === 1 ? 'Single round · win it!' : S.lastRound && S.R.type !== 'final' ? 'FINAL · last one standing wins' : S.cutNext ? `Round ${S.roundNo + 1}${S.totalRounds ? "/" + S.totalRounds : ""} · bottom ${S.cutNext} cut after this` : S.totalRounds ? `Round ${S.roundNo + 1}/${S.totalRounds}` : `Round ${S.roundNo + 1}`;
  setHTML('#hud-round', `<span class="ic">${Rd.icon}</span>${esc(Rd.name)}<small>${roundTag}</small>`);
  setHTML('#hud-timer', showTimer ? (S.overtime ? 'OT' : `${mm}:${String(ss).padStart(2, '0')}`) : '');
  $('#hud-timer').classList.toggle('low', showTimer && (tl < 10 || S.overtime));
  tension.update(S.overtime ? 99 : tl, showTimer);
  const P = W.players, act = P.filter((p) => !p.out);
  let info = '';
  // counts players over the line (it read like "levels completed" before, so it says players)
  if (Rd.type === 'race') info = S.mode === 'knockout' ? `🏁 <b>${S.finishCount || P.filter((p) => p.done).length}</b> of ${S.Q} spots taken` : `🏁 <b>${P.filter((p) => p.done).length}</b> of ${P.length} players finished`;
  else if (Rd.type === 'survival' && Rd.respawnFalls) info = `💪 Don't fall! <b>${P.filter((p) => !p.falls).length}</b> still spotless`;
  else if (Rd.type === 'survival') info = `💪 Still standing <b>${act.length}</b>${S.mode === 'knockout' ? ` · top ${S.Q} go through` : ''}`;
  else if (Rd.type === 'tag') info = `🦊 Tails <b>${P.filter((p) => p.tail).length}</b> / ${P.length}`;
  else if (Rd.type === 'final') info = `👑 Grab the crown!`;
  else if (Rd.type === 'team' && Rd.teamScores) { const ts = Rd.teamScores(); info = `🥚 <b style="color:${SIDES[0].css}">${SIDES[0].name} ${ts[0]}</b> · <b style="color:${SIDES[1].css}">${SIDES[1].name} ${ts[1]}</b>`; }
  // Beat Bounce: the bar as four dots (the fourth is the drop), and the tempo
  if (S.overtime && S.phase === 'play') info += ' <b class="sudden">⏱ OVERTIME</b>';
  else if (Rd.sudden && S.phase === 'play' && W.t > Rd.sudden) info += ' <b class="sudden">⚡ SUDDEN DEATH</b>';
  if (Rd.beatAt && S.phase === 'play') { const b = Rd.beatAt(W.t), k = b.bt >= 0 ? ((b.n % 4) + 4) % 4 : -1; info += ` <span class="beatdots">${[0, 1, 2, 3].map((i) => `<i class="${i <= k ? 'on' : ''}${i === 3 ? ' drop' : ''}"></i>`).join('')}</span> ${Math.round(b.bpm)} bpm`; }
  setHTML('#hud-info', info);
  // standings (party)
  if (Rd.type === 'team' && Rd.teamScores && S.phase !== 'intro') {
    // Egg Heist: who has scored for their team this round, with a team stripe
    const top = [...P].sort((a, b) => (b.eggs || 0) - (a.eggs || 0)).slice(0, 8);
    setHTML('#hud-standings', top.map((p) => `<div class="st team ${app.locals.includes(p) ? 'me' : ''}" style="--tc:${SIDES[p.side] ? SIDES[p.side].css : '#999'}"><span class="dot" style="--c:#${COLORS[(p.color || 0) % 12][1].toString(16).padStart(6, '0')}"></span>${esc(p.name)}<b>${p.egg ? '🥚 ' : ''}${p.eggs || 0}</b></div>`).join(''));
  } else if (S.mode === 'party' && !(S.totalRounds === 1)) {
    const all = S.roster.filter((r) => r.alive).sort((a, b) => b.score - a.score), rk = rankAll(all), top = all.slice(0, 6);
    setHTML('#hud-standings', top.map((r, i) => `<div class="st ${app.locals.some((p) => p.id === r.id) ? 'me' : ''}"><i class="rk">${placeText(rk[i].rank, rk[i].tied, { short: true })}</i><span class="dot" style="--c:#${COLORS[r.color % 12][1].toString(16).padStart(6, '0')}"></span>${rk[i].rank === 1 && r.score > 0 ? '👑' : ''}${esc(r.name)}<b>${r.score}</b></div>`).join(''));
  } else setHTML('#hud-standings', '');
  // per view badges (position, boost)
  app.locals.forEach((p, i) => {
    let s = '';
    if (Rd.type === 'race' && S.phase === 'play') {
      const order = [...P].sort((a, b) => S.progress(b) - S.progress(a));
      const pos = order.indexOf(p) + 1;
      if (!p.done) s += `<div class="pos">${ordinal(pos)}</div>` + courseBar(Rd, p);
    }
    if (Rd.type === 'race' && p.done && (S.phase === 'play' || S.phase === 'over')) {
      s += `<div class="boost done">🏁 You finished ${ordinal(p.rank || 1)}!</div>`;
      // you're safe, so you're a ghost: run it again for fun, you can't touch anyone or change anything
      if (p.ghost && S.phase === 'play') s += `<div class="boost ghosty">👻 You're a ghost · run it again for fun${p.ghostRun ? '' : '…'}<small>You can't touch anyone or change the result</small></div>`;
    }
    if (p.speedMul > 1.005) s += `<div class="boost">⚡ Underdog boost +${Math.round((p.speedMul - 1) * 100)}%</div>`;
    else if (p.speedMul < 0.995) s += `<div class="boost crown">👑 Leader's crown −${Math.round((1 - p.speedMul) * 100)}%</div>`;
    if (Rd.type === 'tag') s += `<div class="boost ${p.tail ? '' : 'bad'}">${p.tail ? '🦊 You have a tail! Run!' : '🎯 Steal a tail!'}</div>`;
    if (Rd.type === 'team' && SIDES[p.side]) s += `<div class="boost" style="--tc:${SIDES[p.side].css}"><b style="color:${SIDES[p.side].css}">${SIDES[p.side].name} team</b> · ${p.egg ? '🥚 Take it to your nest!' : '🎯 Grab an egg, or dive on a carrier'}</div>`;
    if (Rd.respawnFalls) s += `<div class="boost ${p.falls ? 'bad' : ''}">${p.hidden ? 'Back in a sec… · ' : ''}Falls: ${p.falls || 0} · fewest falls wins</div>`;
    else if (p.out || (p.hidden && Rd.type === 'survival')) s += `<div class="boost bad">Spectating · Jump to switch</div>`;
    setHTML(`#vbadge${i}`, s);
  });
  for (let i = app.locals.length; i < 2; i++) setHTML(`#vbadge${i}`, '');
  hud.classList.toggle('split', app.views.length > 1);
  // hint during countdown
  const hint = S.phase === 'count' && !app.watch ? (isTouch && lastDevice === 'touch' ? 'Left thumb: move · JUMP and DIVE buttons · drag right side to look' : app.locals.length > 1 ? 'P1: WASD · Space · Shift      P2: Arrows · Return · .' : lastDevice === 'pad' ? 'Stick to move · A jump · X dive · right stick camera' : 'WASD move · Space jump · Shift dive · mouse camera (click)') : '';
  setHTML('#hud-hint', hint);
}
const htmlCache = {};
function setHTML(sel, h) { if (htmlCache[sel] === h) return; htmlCache[sel] = h; const el = $(sel); if (el) el.innerHTML = h; }

function countdown() {
  [3, 2, 1].forEach((n, i) => setTimeout(() => { if (app.show && app.show.phase === 'count') { bigText(String(n), 'count'); sfx('count'); } }, i * 1000));
}
function bigText(t, cls) {
  const el = $('#hud-center'); el.innerHTML = `<div class="bigtxt ${cls}">${esc(t)}</div>`;
  clearTimeout(bigText.to); bigText.to = setTimeout(() => { el.innerHTML = ''; }, 950);
}
function viewMsg(i, t, cls, dur = 2.2) {
  const el = $(`#vmsg${i}`); if (!el) return;
  el.innerHTML = `<div class="vm ${cls}">${esc(t)}</div>`;
  clearTimeout(el.to); el.to = setTimeout(() => { el.innerHTML = ''; }, dur * 1000);
}
function feed(t) {
  const el = $('#hud-feed'); const d = document.createElement('div'); d.textContent = t; el.prepend(d);
  while (el.children.length > 4) el.lastChild.remove();
  setTimeout(() => d.classList.add('fade'), 3500); setTimeout(() => d.remove(), 4200);
}
const tension = makeTension({ el: () => $('#hud-timer'), setRate: setMusicRate, tick: () => sfx('count'), announce: (t) => toast(t) });
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.to); toast.to = setTimeout(() => el.classList.remove('on'), 2600); }

// plain-language "what do I do" line per round type, plus the keys that matter
const ROUND_TIPS = {
  race: '🏁 Run to the finish line. Dive for a burst of speed and to slide under bars. Finish and you turn into a 👻 ghost who can run it again for fun.',
  survival: '🛟 Stay on the course. Fall into the goo and you are out of this round.',
  tag: '🦊 Have a tail when time runs out. Dive into someone with a tail to steal it.',
  team: '🥚 Walk into an egg to pick it up, carry it to your team\'s nest. Dive into a carrier to steal theirs. Walk into their nest to take one back.',
  final: '👑 Climb the tower and touch the crown at the top first.',
};
function controlChips() {
  const k = (keys, what) => `<span><kbd>${keys}</kbd>${what}</span>`;
  if (isTouch) return k('Left thumb', 'move') + k('JUMP', 'jump') + k('DIVE', 'dive') + k('Drag', 'camera');
  if (cfg.two) return `<b>P1</b>${k('WASD', 'move')}${k('Space', 'jump')}${k('Shift', 'dive')} <b>P2</b>${k('Arrows', 'move')}${k('Return', 'jump')}${k('.', 'dive')}`;
  return k('WASD', 'move') + k('Space', 'jump') + k('Shift', 'dive') + k('Mouse', 'camera') + (padCount() ? k('Gamepad', 'A jump · X dive') : '');
}
function showIntro() {
  const S = app.show, Rd = S.R;
  const type = { race: 'RACE', survival: 'SURVIVAL', tag: 'HUNT', team: 'TEAMS', final: 'THE FINAL' }[Rd.type];
  const single = S.totalRounds === 1;
  const partyFinal = S.lastRound && Rd.type !== 'final' && !single; // Party or Knockout: the final is last one standing
  const mySide = app.locals.length && SIDES[app.locals[0].side];
  const goal = Rd.type === 'team' && S.mode !== 'knockout' ? `The team with more eggs wins${mySide ? `. You're on <b style="color:${mySide.css}">${mySide.name}</b>` : ''}` : Rd.type === 'final' ? 'First to the crown wins the show' : single ? ({ race: 'First over the finish line wins', survival: 'Last one standing wins', tag: 'Hold a tail at the buzzer to win' }[Rd.type] || 'Win the round') : partyFinal ? 'Last one standing wins the show' : S.mode === 'knockout' ? `Top ${S.Q} of ${S.world.players.length} go through` : 'Everyone scores points by placing';
  const tip = Rd.respawnFalls ? '🛟 Stay on the course. Fall in and you pop back up, but every fall costs you: fewest falls wins.'
    : partyFinal && Rd.type === 'survival' ? '🛟 Stay on the course. Fall into the goo and you are out of the show.'
    : Rd.type === 'race' && S.mode === 'party' && !single ? '🏁 Reach the finish before the clock runs out. Not finishing scores nothing and costs you 3 points. Once you finish you turn into a 👻 ghost and can run it again for fun.' : ROUND_TIPS[Rd.type] || '';
  const beatTip = Rd.beatAt ? ' Listen: orange tiles count 1, 2, 3 with the beat and drop on 4.' : '';
  const bestTip = app.best ? ` ⭐ The golden ghost is your best run here (${app.bestT.toFixed(1)} s). Beat it!` : '';
  const el = $('#intro');
  el.innerHTML = `<div class="card t-${Rd.type}"><div class="ricon">${Rd.icon}</div><div class="rtype">${type}</div><div class="rname">${esc(Rd.name)}</div><div class="rdesc">${esc(Rd.desc)}</div><div class="rgoal">${goal}</div>
    <div class="rtip">${tip}${beatTip}${bestTip}</div>
    ${app.watch ? '<div class="rkeys">👀 Watching the CPUs · ← / → follow · 1–4 speed · K skip</div>' : `<div class="rkeys">${controlChips()}</div>`}
    <div class="rno">${S.totalRounds ? `Round ${S.roundNo + 1} of ${S.totalRounds}` : `Round ${S.roundNo + 1}`}</div></div>`;
  el.classList.remove('hidden'); el.classList.remove('out'); void el.offsetWidth; el.classList.add('in');
  sfx('whoosh');
}
function hideIntro() { const el = $('#intro'); el.classList.add('out'); setTimeout(() => el.classList.add('hidden'), 400); }

function showResults() {
  const S = app.show; if (!S.results) return;
  const res = S.results.res;
  if (!S.results.logged) { S.results.logged = true; glog.event('roundEnd', { places: res.map((x) => [x.id, x.place + 1, x.pts]), cut: S.results.cut || [] }); }
  const byId = (id) => S.roster.find((r) => r.id === id) || S.world.players.find((p) => p.id === id);
  const rows = res.map((x) => { const r = byId(x.id); const mine = app.locals.some((p) => p.id === x.id);
    return `<div class="rrow ${x.q ? 'q' : 'nq'} ${mine ? 'me' : ''}"><span class="place">${x.place + 1}</span><span class="dot" style="--c:#${COLORS[(r.color || 0) % 12][1].toString(16).padStart(6, '0')}"></span><span class="nm">${esc(r.name)}</span>
      <span class="tagq">${S.mode === 'knockout' ? (x.q ? '✔ Through' : '✖ Out') : x.dnf ? `DNF −${-x.pts}` : `+${x.pts}${x.team ? ' 🤝' : ''}`}</span></div>`; }).join('');
  let standings = '';
  if (S.mode === 'party') {
    const sorted = [...S.roster].sort((a, b) => (b.alive - a.alive) || b.score - a.score); const max = Math.max(1, ...sorted.map((r) => r.score));
    const cutIds = S.results.cut || [];
    // level totals share a place, and each player on this device is told exactly where they sit
    const inShow = sorted.filter((r) => r.alive), rk = new Map(rankAll(inShow).map((x, i) => [inShow[i].id, x]));
    const mineIn = app.locals.filter((p) => rk.has(p.id));
    const whereLine = mineIn.length ? `<p class="where">${mineIn.map((p) => { const x = rk.get(p.id), who = mineIn.length > 1 ? esc(p.name) + ': ' : ''; return who + (x.tied ? placeText(x.rank, x.tied) : `${placeText(x.rank)} of ${inShow.length}`); }).join(' · ')}</p>` : '';
    const myCut = app.locals.filter((p) => cutIds.includes(p.id));
    const nextCut = S.plan && [1, 2, 3].includes(S.roundNo) ? ' The lowest totals get cut after this next round.' : '';
    standings = (cutIds.length ? `<div class="cutnote">${myCut.length ? `<b>✂ ${esc(myCut.map((p) => p.name).join(' & '))} ${myCut.length > 1 ? 'are' : 'is'} eliminated.</b> You can watch the rest of the show.` : `✂ Cut: <b>${esc(cutIds.map((id) => (S.roster.find((r) => r.id === id) || {}).name).join(', '))}</b>`}</div>` : '')
      + `<h3>Standings</h3>${whereLine}${nextCut ? `<p class="muted small">${nextCut}</p>` : ''}` + sorted.map((r) => `<div class="sbar ${app.locals.some((p) => p.id === r.id) ? 'me' : ''} ${r.alive ? '' : 'cut'}"><span class="nm">${!r.alive ? '✂ ' : `<i class="rk">${placeText(rk.get(r.id).rank, rk.get(r.id).tied, { short: true })}</i> ${rk.get(r.id).rank === 1 ? '👑 ' : ''}`}${esc(r.name)}</span><div class="bar"><i style="width:${(r.score / max) * 100}%;--c:#${COLORS[r.color % 12][1].toString(16).padStart(6, '0')}"></i></div><b>${r.score}</b></div>`).join('');
  } else {
    standings = `<h3>Still in the show</h3><div class="alive">${S.roster.filter((r) => r.alive).map((r) => `<span class="chip" style="--c:#${COLORS[r.color % 12][1].toString(16).padStart(6, '0')}">${esc(r.name)}</span>`).join('')}</div>`;
  }
  const nextTxt = S.results.last ? 'Crowning the champion…' : 'Next round soon…';
  const tm = S.results.teams;
  const teamLine = tm ? `<div class="teamres">${tm.win < 0 ? '' : `<b style="color:${SIDES[tm.win].css}">${SIDES[tm.win].name}</b> wins the eggs`} <span>${SIDES[0].name} ${tm.s[0]} · ${tm.s[1]} ${SIDES[1].name}</span></div>` : '';
  show(`<div class="panel results"><h2>${esc(S.R.name)} · results</h2>${teamLine}<div class="cols"><div class="rlist">${rows}</div><div>${standings}</div></div>
    <div class="row">${S.authority ? `<button class="btn primary" data-go="next">${S.results.last ? 'See the champion' : 'Next round'}</button>` : `<span class="muted">${nextTxt}</span>`}</div></div>`);
  screen.classList.add('overlay');
  if (S.authority && S.results.last) setTimeout(() => { if (app.show === S && S.phase === 'results') advance(); }, PHASE_T.results * 1000);
}

function showChampion() {
  const S = app.show; if (!S) return;
  const id = S.results ? S.results.champ : null;
  const r = S.roster.find((x) => x.id === id) || { name: '?', color: 0 };
  const mine = app.locals.some((p) => p.id === id);
  sfx('crown');
  if (app.watch) { spec.hideBar(true); if (!S.watchRecorded) { S.watchRecorded = true; spec.record(S.results && S.results.champTeam ? S.results.champTeam.map((tid) => (S.roster.find((x) => x.id === tid) || {}).name).join(' & ') : r.name); } }
  for (let k = 0; k < 4; k++) setTimeout(() => { const v = app.views[0]; if (v) R.fx.confetti(v.x + (Math.random() - 0.5) * 6, v.y + 3, v.z + 4, 120, 1.5); }, k * 500);
  const sorted = [...S.roster].sort((a, b) => (b.id === id) - (a.id === id) || b.score - a.score || b.wins - a.wins);
  const hex = (x) => '#' + COLORS[x.color % 12][1].toString(16).padStart(6, '0');
  const rw = best(S.roster.filter((x) => x.id !== id), (x) => x.wins);
  const spl = best(S.roster, (x) => (S.splats || {})[x.id]);
  const awards = awardsHTML([
    rw && { title: 'Round winner', name: rw.p.name, value: `won ${rw.v} round${rw.v > 1 ? 's' : ''}`, color: hex(rw.p) },
    spl && spl.v >= 2 && { title: 'Gravity fan', name: spl.p.name, value: `${spl.v} splats`, color: hex(spl.p) },
  ]);
  const localNames = app.locals.map((p) => (S.roster.find((x) => x.id === p.id) || {}).name).filter(Boolean);
  // every human in the show gets a head-to-head line (online friends too); this device's players are the locals
  const humansR = S.roster.filter((x) => x.human);
  const champ = (x) => x.id === id || !!(S.results && S.results.champTeam && S.results.champTeam.includes(x.id));
  logEnd(S, false);
  if (!S.recorded && !app.watch) { S.recorded = true; recordResult('wobble-rush', humansR.map((x) => ({ name: x.name, won: champ(x), local: app.locals.some((p) => p.id === x.id) })), { mode: cfg.show || '' }); }
  const rivalry = app.watch ? '' : rivalryHTML('wobble-rush', humansR.map((x) => x.name));
  const team = S.results && S.results.champTeam ? S.results.champTeam.map((tid) => S.roster.find((x) => x.id === tid)).filter(Boolean) : null;
  const teamMine = team && team.some((x) => app.locals.some((p) => p.id === x.id));
  show(`<div class="panel champ"><div class="crownbig">👑</div><div class="cname" style="--c:#${COLORS[r.color % 12][1].toString(16).padStart(6, '0')}">${team ? team.map((x) => esc(x.name)).join(' & ') : esc(r.name)}</div>
    <div class="csub">${team ? (teamMine ? 'YOUR TEAM WON THE SHOW!' : 'win the show together!') : mine ? 'YOU WON THE SHOW!' : 'wins the show!'}</div>
    <div class="podium">${sorted.slice(0, 3).map((x, i) => `<div class="pod p${i}"><span>${['🥇', '🥈', '🥉'][i]}</span>${esc(x.name)}${S.mode === 'party' ? `<b>${x.score}</b>${x.id === id && sorted.some((q) => q.score > x.score) ? '<small style="display:block;font-size:11px;opacity:.75;font-weight:700">won the final</small>' : ''}` : ''}</div>`).join('')}</div>
    <div class="row">${S.authority ? `<button class="btn primary big" data-go="rematch">${app.watch ? 'Watch another show' : 'Play again'}</button>` : ''}<button class="btn" data-go="leave">Menu</button></div>
    ${awards}${rivalry ? `<div style="text-align:center">${rivalry}</div>` : ''}${app.watch ? `<div style="text-align:center">${spec.tallyHTML('Shows watched this session')}</div>` : ''}</div>`);
  screen.classList.add('overlay');
}

function togglePause() {
  if (app.mode !== 'game') return;
  if (!screen.classList.contains('hidden') && !app.paused) return;
  app.paused = !app.paused;
  if (app.paused) {
    releasePointer();
    show(`<div class="panel narrow"><h2>Paused</h2>${app.net ? '<p class="muted small">Online games keep running.</p>' : ''}
      <button class="btn primary big" data-go="resume">Resume</button>${app.net ? '' : `<button class="btn" data-go="restart">${app.tut ? 'Restart tutorial' : 'Restart show'}</button>`}<button class="btn" data-go="settings">Settings</button><button class="btn ghost" data-go="leave">${app.tut ? 'Leave tutorial' : 'Leave show'}</button></div>`);
  } else hideScreen();
  if (app.tut && app.tut.t) app.tut.t.show(!app.paused);
}
$('#hud-pause').addEventListener('click', () => togglePause());
// switching tabs or apps pauses a local show
onLeave(() => { if (app.mode === 'game' && !app.net && !app.paused) togglePause(); });

// test hooks: advance the game by N seconds without real time, then draw one frame
window.__wrStep = (sec, drawDt = 1 / 60) => {
  for (let i = 0; i < Math.round(sec * 60); i++) { if (app.mode === 'game') { stepGame(STEP); R.update(STEP, app.show); updateCameras(STEP); } else tickLobby(STEP); endFrame(); }
  if (app.mode === 'game') { R.update(drawDt, app.show); updateCameras(drawDt); R.render(app.views); renderHudFrame(); }
  else { R.update(drawDt, { world: app.lobby.W, R: app.lobby.R }, { tags: false }); R.render([{ x: 0, y: 0, z: 0, yaw: 0.6, pitch: 0.32, dist: 13, fov: 52, shake: 0 }]); }
};
window.__wrStart = (opts = {}) => { Object.assign(cfg, opts); if (opts.plan) { startShow(); } else startShow(); };

GO.title();
// first tap or key anywhere starts the menu music (browsers need a gesture before audio)
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { initAudio(); if (app.mode === 'menu') playMusic('menu'); }, { once: true });
requestAnimationFrame(frame);

// Gamepad menu navigation (D-pad/stick to move, A to press, B to go back) on menus, results and pause.
startPadMenu({
  active: () => !screen.classList.contains('hidden') && !!screen.querySelector('button'),
  root: () => screen,
  back: '[data-go=back], [data-go=title], [data-go=resume]',
});

// Space / Return presses the main button on results, champion and pause screens
continueKey({ active: () => app.mode === 'game' && !screen.classList.contains('hidden'), root: () => screen });

// HUD / text size from the shared comfort settings
applyHudScale('#hud');

// dynamic resolution: keeps the frame rate smooth on slower devices (shared comfort setting)
const resGov = makeResGovernor({ renderer: () => R.r, composer: () => R.composer, bloom: () => R.bloom, shadows: true });
