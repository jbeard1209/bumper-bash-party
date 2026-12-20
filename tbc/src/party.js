// Party / Versus: study with friends, bots or both.
//   Quiz Clash: everyone answers the same question at once; right and fast scores most.
//               The player in last place gets an Underdog bonus (x1.5) to catch up.
//   Hot Seat:   Pop Off style. The question passes around the table; answer before your fuse
//               runs out or lose a heart. Last one standing wins. Trailing players get extra time.
// Works on one device (you + bots, or pass-and-play in Hot Seat), online with a room code
// (each friend on their own phone; the host's device runs the game and has the deck), and
// with no humans at all (watch the bots).
import { choicesFor, answerText, promptOf } from './deck.js';
import { formatsFor, esc } from './ask.js';
import { rankParty, tieLine } from './rank.js';
import { sfx } from './audio.js';
import { openRoom, joinRoom, keepAlive, isPing } from '../../shared/netkit.js';

const PREFIX = 'tbc-study-v1-';
const COLORS = ['#3d8bff', '#ff5fa2', '#2ee59d', '#ffd23f', '#a685ff', '#ff922b', '#3bc9db', '#ff8787', '#a9e34b', '#f783ac'];
const FACES = ['🦊', '🐸', '🐙', '🦄', '🐼', '🐯', '🐵', '🐧', '🐨', '🦁'];
const BOTS = { easy: { name: 'Easy', acc: 0.5, t: [5, 11] }, normal: { name: 'Normal', acc: 0.68, t: [3.5, 9] }, hard: { name: 'Hard', acc: 0.82, t: [2.5, 6] }, genius: { name: 'Genius', acc: 0.93, t: [1.5, 4] } };
const LV = Object.keys(BOTS);
const BOT_NAMES = ['Buffett Bot', 'Bull', 'Bear', 'Penny', 'Dividend', 'Ticker', 'Margin', 'Alpha', 'Beta', 'Hedge'];
const CLASH_SECS = 15, REVEAL_MS = 3200, SEAT_HEARTS = 3;
const $ = (q, el = document) => el.querySelector(q);
const rnd = (a, b) => a + Math.random() * (b - a);
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
const load = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const makeCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 5; i++) c += A[Math.floor(Math.random() * A.length)]; return c; };

// ------------------------------------------------------------------ the match (runs on the host / single device)
class Match {
  constructor({ mode, players, cards, deckCards, total, onChange }) {
    Object.assign(this, { mode, cards, deckCards, total, onChange });
    this.players = players.map((p) => ({ ...p, score: 0, hearts: SEAT_HEARTS, out: false, streak: 0, ans: null, right: 0, time: 0 }));
    this.qi = 0; this.phase = 'q'; this.turn = 0; this.history = []; this.timers = []; this.round = 0;
    this.order = cards.slice().sort(() => Math.random() - 0.5);
  }
  alive() { return this.players.filter((p) => !p.out); }
  later(ms, fn) { const t = setTimeout(fn, ms); this.timers.push(t); }
  stop() { this.timers.forEach(clearTimeout); this.timers = []; this.stopped = true; }
  start() { this.nextQ(); }
  makeQ() {
    // multiple choice or true/false only: fair for bots and quick to show on every phone
    for (let k = 0; k < this.order.length; k++) {
      const c = this.order[(this.qi + k) % this.order.length];
      const f = formatsFor(c);
      if (f.includes('tf')) return { c, prompt: promptOf(c), opts: ['True', 'False'], right: c.a ? 0 : 1, topic: c.topic };
      if (f.includes('mc') && promptOf(c).length < 240) { const { opts, right } = choicesFor(c, this.deckCards, this.qi + 1); if (opts.length >= 2 && opts.every((o) => o.length < 160)) return { c, prompt: promptOf(c), opts, right, topic: c.topic }; }
    }
    return null;
  }
  nextQ() {
    if (this.stopped) return;
    if (this.mode === 'clash' && this.qi >= this.total) return this.over();
    if (this.mode === 'seat' && this.alive().length <= 1 && this.players.length > 1) return this.over();
    const q = this.makeQ(); if (!q) return this.over();
    this.q = q; this.qi++; this.phase = 'q';
    for (const p of this.players) p.ans = null;
    if (this.mode === 'clash') {
      this.limit = CLASH_SECS * 1000; this.endsAt = Date.now() + this.limit;
      const scores = this.players.map((p) => p.score); const low = Math.min(...scores), high = Math.max(...scores);
      for (const p of this.players) p.underdog = this.qi > 2 && high - low >= 600 && p.score === low;
      for (const p of this.players) if (p.bot) this.botPlan(p, CLASH_SECS);
      this.later(this.limit + 50, () => this.reveal());
    } else {
      const alive = this.alive();
      if (this.cur == null || this.players[this.cur].out) this.cur = this.players.findIndex((p) => !p.out);
      const p = this.players[this.cur];
      // fuse shrinks each lap; whoever has fewer hearts than the leader gets extra time
      const lap = Math.floor((this.qi - 1) / Math.max(1, alive.length));
      const maxH = Math.max(...alive.map((x) => x.hearts));
      const bonus = (maxH - p.hearts) * 2;
      this.limit = Math.max(6, 14 - lap * 1.5 + bonus) * 1000; this.bonus = bonus;
      this.endsAt = Date.now() + this.limit;
      if (p.bot) this.botPlan(p, this.limit / 1000);
      this.later(this.limit + 50, () => { if (this.phase === 'q' && this.players[this.cur].ans == null) this.answer(this.players[this.cur].id, -1); });
    }
    this.onChange();
  }
  botPlan(p, secs) {
    const L = BOTS[p.level] || BOTS.normal;
    const hard = this.q.c.diff === 3 ? 0.88 : this.q.c.diff === 1 ? 1.08 : 1;
    const ok = Math.random() < L.acc * hard;
    const t = Math.min(secs * 0.92, rnd(L.t[0], L.t[1]) * (this.mode === 'seat' ? Math.min(1, secs / 12) : 1)) * 1000;
    const wrong = this.q.opts.map((_, i) => i).filter((i) => i !== this.q.right);
    const pick = ok ? this.q.right : wrong[Math.floor(Math.random() * wrong.length)];
    this.later(t, () => this.answer(p.id, pick));
  }
  answer(pid, i) {
    if (this.phase !== 'q') return;
    const p = this.players.find((x) => x.id === pid); if (!p || p.ans != null || p.out) return;
    if (this.mode === 'seat' && this.players[this.cur] !== p) return;
    p.ans = i; p.ansAt = Date.now();
    if (this.mode === 'clash') { this.onChange(); if (this.players.every((x) => x.ans != null)) this.reveal(); }
    else this.reveal();
  }
  reveal() {
    if (this.phase !== 'q') return;
    this.phase = 'reveal';
    const q = this.q;
    // time spent on this question (the whole fuse if they never answered): settles a level finish
    for (const p of this.mode === 'clash' ? this.players : [this.players[this.cur]]) p.time += p.ans != null && p.ansAt ? Math.max(0, Math.min(this.limit, p.ansAt - (this.endsAt - this.limit))) : this.limit;
    if (this.mode === 'clash') {
      for (const p of this.players) {
        p.gain = 0;
        if (p.ans === q.right) {
          const left = Math.max(0, this.endsAt - p.ansAt) / this.limit;
          p.streak++; p.right++;
          p.gain = Math.round((500 + 500 * left + (p.streak >= 3 ? 100 : 0)) * (p.underdog ? 1.5 : 1) / 10) * 10;
          p.score += p.gain;
        } else p.streak = 0;
      }
    } else {
      const p = this.players[this.cur];
      p.gain = 0;
      if (p.ans === q.right) { p.score++; p.right++; p.streak++; p.gain = 1; }
      else { p.hearts--; p.streak = 0; p.popped = true; if (p.hearts <= 0) p.out = true; }
      // pass to the next player still in
      let n = this.cur; for (let k = 0; k < this.players.length; k++) { n = (n + 1) % this.players.length; if (!this.players[n].out) break; }
      this.nextCur = n;
    }
    this.history.push({ prompt: q.prompt, right: q.opts[q.right], ans: Object.fromEntries(this.players.map((p) => [p.id, p.ans])) });
    this.onChange();
    this.later(this.mode === 'seat' ? 1900 : REVEAL_MS, () => { for (const p of this.players) p.popped = false; if (this.mode === 'seat') this.cur = this.nextCur; this.nextQ(); });
  }
  over() { this.phase = 'over'; this.stop(); this.stopped = false; this.onChange(); }
  // what every screen draws (sent to guests as is)
  snap() {
    const q = this.q;
    return {
      mode: this.mode, phase: this.phase, qi: this.qi, total: this.total, left: Math.max(0, (this.endsAt || 0) - Date.now()), limit: this.limit, bonus: this.bonus || 0,
      q: q && { prompt: q.prompt, opts: q.opts, topic: q.topic, right: this.phase === 'q' ? -1 : q.right, why: this.phase === 'q' ? '' : q.c.why || '' },
      cur: this.mode === 'seat' ? this.players[this.cur]?.id : null,
      players: this.players.map((p) => ({ id: p.id, name: p.name, face: p.face, color: p.color, bot: !!p.bot, level: p.level, remote: !!p.remote, score: p.score, hearts: p.hearts, out: p.out, answered: p.ans != null, ans: this.phase === 'q' ? null : p.ans, gain: p.gain || 0, underdog: !!p.underdog, popped: !!p.popped, right: p.right, time: p.time || 0 })),
      history: this.phase === 'over' ? this.history : null,
    };
  }
}

// ------------------------------------------------------------------ setup screen
let ACTIVE = null; // { match, host, client, mine:Set, timer }
function cleanup() {
  if (!ACTIVE) return;
  try { ACTIVE.match && ACTIVE.match.stop(); } catch (e) { /* ignore */ }
  try { ACTIVE.host && ACTIVE.host.peer.destroy(); } catch (e) { /* ignore */ }
  try { ACTIVE.client && ACTIVE.client.peer.destroy(); } catch (e) { /* ignore */ }
  clearInterval(ACTIVE.timer); removeEventListener('keydown', ACTIVE.key || (() => {}));
  ACTIVE = null;
}

export function startParty(ctx) {
  cleanup();
  const cs = ctx.pool();
  if (cs.length < 4) { ctx.toast('Party needs at least 4 cards in the chosen topics.'); return; }
  const set = Object.assign({ mode: 'clash', n: 10, name: ctx.store.settings.name || 'You' }, load('tbc_party', {}));
  let seats = load('tbc_party_seats', null);
  if (!Array.isArray(seats) || !seats.length) seats = [{ id: 'me', name: set.name, face: '🦊', human: true }, { id: 'b1', name: 'Bull', bot: true, level: 'normal' }, { id: 'b2', name: 'Bear', bot: true, level: 'hard' }];
  seats = seats.filter((s) => !s.remote);
  const ui = ctx.openPlay('Party', () => { cleanup(); ctx.home(); });
  ui.prog.parentElement.style.visibility = 'hidden';
  ACTIVE = { mine: new Set() };
  let host = null;
  const remote = new Map(); // conn peer -> seat
  const persist = () => { save('tbc_party', set); save('tbc_party_seats', seats.filter((s) => !s.remote)); };
  const colorOf = (i) => COLORS[i % COLORS.length];
  const draw = () => {
    const humansHere = seats.filter((s) => s.human).length;
    ui.body.innerHTML = `<div style="overflow-y:auto;flex:1">
      <div class="panel"><div class="seg">${[['clash', '⚔️ Quiz Clash'], ['seat', '🎈 Hot Seat']].map(([k, n]) => `<button data-m="${k}" class="${set.mode === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <p class="mute small" style="margin:8px 0 0">${set.mode === 'clash' ? 'Everyone answers every question. Right and fast scores most. Last place gets an Underdog ×1.5 bonus.' : 'Take turns. Answer before your fuse runs out or lose a heart (3 each). Players behind get extra seconds. Last one standing wins. Pass the phone between turns.'}</p>
      ${set.mode === 'clash' ? `<div class="seg" style="margin-top:10px">${[5, 10, 15, 20].map((n) => `<button data-n="${n}" class="${set.n === n ? 'on' : ''}">${n} questions</button>`).join('')}</div>` : ''}</div>
      <div class="sec"><div class="hd"><h3 class="h">Players · ${seats.length}/10</h3></div><div class="seats">${seats.map((s, i) => `<div class="seat" style="--c:${colorOf(i)}"><div class="av">${s.bot ? '🤖' : esc(s.face || FACES[i % FACES.length])}</div><div style="min-width:0"><div class="nm">${esc(s.name)}</div><div class="sub">${s.bot ? `<button class="chip" data-lv="${i}" style="padding:2px 8px;font-size:12px">${BOTS[s.level].name} ▸</button>` : s.remote ? '📱 online' : s.id === 'me' ? '<button class="chip" data-rename style="padding:2px 8px;font-size:12px">you · rename</button>' : 'this device'}</div></div>${seats.length > 1 ? `<button class="rm" data-rm="${i}" aria-label="Remove">✕</button>` : ''}</div>`).join('')}</div>
        <div class="row wrap2" style="margin-top:10px"><button class="btn" data-add="bot" ${seats.length >= 10 ? 'disabled' : ''}>🤖 Add bot</button>${set.mode === 'seat' ? `<button class="btn" data-add="local" ${seats.length >= 10 ? 'disabled' : ''}>🙋 Add player here</button>` : ''}${seats.some((s) => s.id === 'me') ? '' : '<button class="btn" data-add="me">＋ Add me back</button>'}</div>
        ${set.mode === 'clash' && humansHere > 1 ? '<p class="warn">Quiz Clash needs one phone per person. Friends can join online with the room code, or switch to Hot Seat to share this phone.</p>' : ''}
        ${!seats.some((s) => s.human || s.remote) ? '<p class="mute small">No humans: you’ll watch the bots play.</p>' : ''}</div>
      <div class="sec panel"><h3 class="h">Play online</h3>
        ${host ? `<p class="mute small">Friends open this game and tap Join, or use this link:</p><div class="code">${host.code}</div><div class="row" style="justify-content:center;margin-top:6px"><button class="btn" data-k="share">🔗 Share link</button></div>` : `<p class="mute small">Each friend plays on their own phone. Your device runs the game with your deck, so they don’t need it.</p><div class="row wrap2"><button class="btn" data-k="host">📡 Open a room</button><input type="text" id="jc" placeholder="Room code" maxlength="5" style="width:140px;text-transform:uppercase"><button class="btn" data-k="join">Join</button></div>`}
      </div></div>
      <div class="row" style="margin-top:10px"><button class="btn pri big wide" data-act="start">${!seats.some((s) => s.human || s.remote) ? '👀 Watch bots' : '▶ Start'}</button></div>`;
  };
  draw();
  ui.body.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    sfx('tap');
    if (b.dataset.m) { set.mode = b.dataset.m; if (set.mode === 'clash') { const firstHuman = seats.findIndex((s) => s.human); seats = seats.filter((s, i) => !s.human || i === firstHuman); } }
    else if (b.dataset.n) set.n = +b.dataset.n;
    else if (b.dataset.lv != null) { const s = seats[+b.dataset.lv]; s.level = LV[(LV.indexOf(s.level) + 1) % LV.length]; }
    else if (b.dataset.rm != null) { const s = seats[+b.dataset.rm]; if (s.remote) { const c = [...remote.entries()].find(([, v]) => v === s); if (c) try { c[0].close(); } catch (err) { /* ignore */ } } seats.splice(+b.dataset.rm, 1); }
    else if (b.dataset.add === 'bot') { const used = new Set(seats.map((s) => s.name)); seats.push({ id: 'b' + Date.now().toString(36), name: BOT_NAMES.find((n) => !used.has(n)) || 'Bot', bot: true, level: 'normal' }); }
    else if (b.dataset.add === 'local') { const n = prompt('Player name', 'Player ' + (seats.length + 1)); if (n) seats.push({ id: 'h' + Date.now().toString(36), name: n.trim().slice(0, 14) || 'Player', human: true, face: FACES[seats.length % FACES.length] }); }
    else if (b.dataset.add === 'me') seats.unshift({ id: 'me', name: set.name, face: '🦊', human: true });
    else if (b.hasAttribute('data-rename')) { const n = prompt('Your name', set.name); if (n && n.trim()) { set.name = n.trim().slice(0, 14); ctx.store.settings.name = set.name; ctx.store.saveSettings(); const me = seats.find((s) => s.id === 'me'); if (me) me.name = set.name; } }
    else if (b.dataset.k === 'host') {
      b.disabled = true; b.textContent = 'Opening…';
      try {
        const code = makeCode();
        const r = await openRoom({ prefix: PREFIX, code, makeCode, peerOpts: window.TBC_PEER_OPTS, onConnection: (conn) => {
          conn.on('open', () => { keepAlive(conn); });
          conn.on('data', (d) => {
            if (!d || isPing(d)) return;
            if (d.t === 'hello') {
              if (seats.length >= 10 || ACTIVE.match) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); return; }
              const s = { id: 'r' + Math.random().toString(36).slice(2, 7), name: String(d.name || 'Guest').replace(/[<>&"']/g, '').slice(0, 14) || 'Guest', remote: true, face: FACES[seats.length % FACES.length] };
              seats.push(s); remote.set(conn, s); conn.send({ t: 'lobby', you: s.id }); ctx.toast(s.name + ' joined'); sfx('match'); if (!ACTIVE.match) draw();
            } else if (d.t === 'ans' && ACTIVE.match) { const s = remote.get(conn); if (s) ACTIVE.match.answer(s.id, d.i | 0); }
          });
          conn.on('close', () => { const s = remote.get(conn); remote.delete(conn); if (!s) return; ctx.toast(s.name + ' left'); if (ACTIVE && ACTIVE.match) { const p = ACTIVE.match.players.find((x) => x.id === s.id); if (p) { p.bot = true; p.level = 'normal'; p.remote = false; p.name += ' (bot)'; } } else { seats = seats.filter((x) => x !== s); draw(); } });
        } });
        host = { peer: r.peer, code: r.code, remote }; ACTIVE.host = host;
      } catch (err) { ctx.toast(err.message || 'Could not open a room', 5000); }
    } else if (b.dataset.k === 'share') {
      const url = location.origin + location.pathname + '?join=' + host.code;
      try { if (navigator.share) await navigator.share({ title: 'Join my study party', text: 'Room ' + host.code, url }); else { await navigator.clipboard.writeText(url); ctx.toast('Link copied'); } } catch (err) { /* cancelled */ }
    } else if (b.dataset.k === 'join') { const c = ($('#jc', ui.body).value || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length < 5) { ctx.toast('Type the 5-letter room code'); return; } cleanup(); joinParty(ctx, c); return; }
    else if (b.dataset.act === 'start') {
      if (seats.length < 1) return;
      if (set.mode === 'clash' && seats.filter((s) => s.human).length > 1) { ctx.toast('One person per phone in Quiz Clash. Switch to Hot Seat to share this phone.'); return; }
      if (set.mode === 'seat' && seats.length < 2) { ctx.toast('Hot Seat needs at least 2 players. Add a bot.'); return; }
      persist();
      begin();
      return;
    }
    persist(); draw();
  };
  function begin() {
    lastKey = '';
    const players = seats.map((s, i) => ({ id: s.id, name: s.name, face: s.bot ? '🤖' : s.face || FACES[i % FACES.length], color: colorOf(i), bot: !!s.bot, level: s.level, remote: !!s.remote, human: !!s.human }));
    for (const p of players) if (p.human) ACTIVE.mine.add(p.id);
    const send = (msg) => { for (const c of remote.keys()) if (c.open) c.send(msg); };
    const match = new Match({ mode: set.mode, players, cards: cs, deckCards: ctx.deck().cards, total: set.n, onChange: () => { const s = match.snap(); send({ t: 'snap', s }); render(ctx, ui, s, (i, pid) => match.answer(pid, i), () => { cleanup(); startParty(ctx); }); } });
    ACTIVE.match = match;
    send({ t: 'start' });
    ACTIVE.timer = setInterval(() => tickClock(ui, match.snap()), 200);
    match.start();
  }
}

// ------------------------------------------------------------------ joining a room (guest)
export async function joinParty(ctx, code) {
  cleanup();
  const ui = ctx.openPlay('Party', () => { cleanup(); history.replaceState(null, '', location.pathname); ctx.home(); });
  ui.prog.parentElement.style.visibility = 'hidden';
  const name = ctx.store.settings.name || '';
  ui.body.innerHTML = `<div class="panel"><h3 class="h">Join room ${esc(code)}</h3><label class="mute small">Your name</label><input type="text" id="nm" value="${esc(name)}" maxlength="14" placeholder="Name"><div class="row" style="margin-top:10px"><button class="btn pri big wide" data-act="go">Join</button></div><p class="mute small" id="st"></p></div>`;
  ACTIVE = { mine: new Set() }; lastKey = '';
  $('[data-act=go]', ui.body).onclick = async () => {
    const nm = $('#nm', ui.body).value.trim().slice(0, 14) || 'Guest';
    ctx.store.settings.name = nm; ctx.store.saveSettings();
    $('#st', ui.body).textContent = 'Connecting…';
    try {
      const { peer, conn } = await joinRoom({ prefix: PREFIX, code, peerOpts: window.TBC_PEER_OPTS, noun: 'room' });
      ACTIVE.client = { peer, conn };
      keepAlive(conn);
      conn.on('data', (d) => {
        if (!d || isPing(d)) return;
        if (d.t === 'full') { ctx.toast('That room is full or already playing'); }
        else if (d.t === 'lobby') { ACTIVE.mine = new Set([d.you]); ui.body.innerHTML = `<div class="score q"><div class="h" style="font-size:28px">You’re in! 🎉</div><p class="mute">Waiting for the host to start…</p></div>`; }
        else if (d.t === 'snap') { ACTIVE.snap = d.s; ACTIVE.snapAt = Date.now(); render(ctx, ui, d.s, (i) => conn.send({ t: 'ans', i }), null); }
      });
      conn.on('close', () => { if (ACTIVE && ACTIVE.client) { ctx.toast('The host left the room', 4000); } });
      conn.send({ t: 'hello', name: nm });
      ACTIVE.timer = setInterval(() => { if (ACTIVE.snap) tickClock(ui, { ...ACTIVE.snap, left: ACTIVE.snap.left - (Date.now() - ACTIVE.snapAt) }); }, 200);
    } catch (err) { $('#st', ui.body).textContent = err.message || 'Could not join'; }
  };
}

// ------------------------------------------------------------------ drawing (same for host and guests)
function tickClock(ui, s) {
  const f = $('.fuse i', ui.body), t = $('.fuse span', ui.body);
  if (!f || s.phase !== 'q') return;
  const left = Math.max(0, s.left);
  f.style.width = (left / s.limit) * 100 + '%';
  if (t) t.textContent = Math.ceil(left / 1000) + 's';
}
let lastKey = '';
function render(ctx, ui, s, answer, again) {
  const mine = ACTIVE ? ACTIVE.mine : new Set();
  ui.meta.textContent = s.mode === 'clash' ? `Q ${Math.min(s.qi, s.total)}/${s.total}` : `Q ${s.qi}`;
  const { order: sorted, why } = rankParty(s.players, s.mode);
  if (s.phase === 'over') {
    if (lastKey === 'over') return; lastKey = 'over';
    sfx('win'); ctx.confetti(150);
    const top = sorted.slice(0, 3);
    const podium = [top[1], top[0], top[2]].filter(Boolean).map((p) => { const place = sorted.indexOf(p); return `<div><div class="av" style="--c:${p.color}">${esc(p.face)}</div><b>${esc(p.name)}</b><div class="blk" style="height:${[110, 80, 60][place]}px">${place + 1}</div></div>`; }).join('');
    ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div class="score"><div class="h" style="font-size:30px">${esc(sorted[0].name)} wins!</div>${tieLine(why, sorted[0].name, s.mode) ? `<p class="mute small" style="margin:2px 0 8px">${esc(tieLine(why, sorted[0].name, s.mode))}</p>` : ''}<div class="podium">${podium}</div></div>
      <div class="seats">${sorted.map((p, i) => `<div class="seat" style="--c:${p.color}"><div class="av">${esc(p.face)}</div><div style="min-width:0"><div class="nm">${i + 1}. ${esc(p.name)}</div><div class="sub">${p.right} right</div></div><div class="pts">${s.mode === 'clash' ? p.score : '♥'.repeat(Math.max(0, p.hearts))}</div></div>`).join('')}</div>
      ${s.history ? `<div class="sec"><div class="hd"><h3 class="h">Questions</h3></div><div class="review">${s.history.map((h) => `<div class="rv"><div class="qq">${esc(h.prompt)}</div><div class="aa">Answer: <b>${esc(h.right)}</b></div></div>`).join('')}</div></div>` : ''}
      <div class="row" style="justify-content:center;margin-top:12px"><button class="btn" data-k="home">Done</button>${again ? '<button class="btn pri big" data-k="again">Play again</button>' : ''}</div></div>`;
    $('[data-k=home]', ui.body).onclick = () => { cleanup(); ctx.home(); };
    const a = $('[data-k=again]', ui.body); if (a) a.onclick = again;
    return;
  }
  const curP = s.players.find((p) => p.id === s.cur);
  const canAnswer = s.phase === 'q' && (s.mode === 'clash' ? s.players.some((p) => mine.has(p.id) && !p.answered) : curP && mine.has(curP.id) && !curP.answered);
  const me = s.mode === 'clash' ? s.players.find((p) => mine.has(p.id)) : curP;
  const key = `${s.qi}:${s.phase}:${s.players.map((p) => +p.answered).join('')}`;
  if (key === lastKey) return; lastKey = key;
  if (s.phase === 'q' && s.players.every((p) => !p.answered)) sfx('flip');
  if (s.phase === 'reveal') { const p = s.mode === 'seat' ? curP : me; if (p) sfx(p.ans === s.q.right ? 'right' : s.mode === 'seat' ? 'pop' : 'wrong'); }
  const board = `<div class="board">${sorted.map((p) => `<div class="seat ${s.cur === p.id ? 'turn' : ''} ${p.out ? 'out' : ''} ${s.mode === 'clash' && p.answered && s.phase === 'q' ? 'ans' : ''}" style="--c:${p.color}"><div class="av">${esc(p.face)}</div><div style="min-width:0"><div class="nm">${esc(p.name)}</div><div class="sub">${s.mode === 'clash' ? (s.phase === 'reveal' && p.gain ? `<span class="up">+${p.gain}</span>` : p.underdog ? '<span class="under-dog">Underdog ×1.5</span>' : p.bot ? '🤖 ' + BOTS[p.level]?.name : '') : `<span class="hearts">${'❤️'.repeat(Math.max(0, p.hearts))}${'🖤'.repeat(Math.max(0, SEAT_HEARTS - p.hearts))}</span>`}</div></div><div class="pts">${s.mode === 'clash' ? p.score : p.score}</div></div>`).join('')}</div>`;
  const whose = s.mode === 'seat' && curP ? `<div class="whose">${s.phase === 'q' ? (mine.has(curP.id) ? `${esc(curP.name)}, your turn!${s.bonus ? ` <span class="under-dog">+${s.bonus}s catch-up</span>` : ''}` : `${esc(curP.name)}${curP.bot ? ' is thinking…' : '’s turn'}`) : curP.ans === s.q.right ? `✓ ${esc(curP.name)} got it` : `💥 Pop! ${esc(curP.name)} loses a heart`}</div>` : '';
  const q = s.q;
  ui.body.innerHTML = `<div class="q" style="gap:10px">${board}${whose}<div class="fuse"><i style="width:${s.phase === 'q' ? (s.left / s.limit) * 100 : 0}%"></i><span></span></div>
    <div class="qcard"><div class="tags"><span>${esc(q.topic)}</span></div><div class="p ${q.prompt.length > 110 ? 'long' : ''}">${esc(q.prompt)}</div></div>
    <div class="opts ${q.opts.length === 2 && q.opts[0] === 'True' ? 'tf' : ''}">${q.opts.map((o, i) => { const mineAns = me && me.ans; let cls = ''; if (s.phase === 'reveal') cls = i === q.right ? 'right' : i === mineAns ? 'wrong' : 'dim'; return `<button class="opt ${cls}" data-i="${i}" ${canAnswer ? '' : 'disabled'}>${q.opts.length === 2 && q.opts[0] === 'True' ? esc(o) : `<span class="k">${i + 1}</span><span>${esc(o)}</span>`}</button>`; }).join('')}</div>
    ${s.phase === 'q' && s.mode === 'clash' && me && me.answered ? '<p class="mute" style="text-align:center">Locked in. Waiting for the others…</p>' : ''}
    ${s.phase === 'reveal' && q.why ? `<p class="mute small">${esc(q.why)}</p>` : ''}</div>`;
  if (canAnswer) {
    const pid = s.mode === 'clash' ? [...mine].find((id) => s.players.find((p) => p.id === id && !p.answered)) : curP.id;
    const go = (i) => { ui.body.querySelectorAll('.opt').forEach((b) => (b.disabled = true)); ui.body.querySelector(`.opt[data-i="${i}"]`)?.classList.add('sel'); sfx('tap'); answer(i, pid); };
    ui.body.querySelectorAll('.opt').forEach((b) => (b.onclick = () => go(+b.dataset.i)));
    if (ACTIVE) { removeEventListener('keydown', ACTIVE.key || (() => {})); ACTIVE.key = (e) => { const n = parseInt(e.key, 10); if (n >= 1 && n <= q.opts.length && !ui.body.querySelector('.opt[disabled]')) go(n - 1); }; addEventListener('keydown', ACTIVE.key); }
  }
  tickClock(ui, s);
}
