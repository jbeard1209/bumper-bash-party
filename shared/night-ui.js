// The hub's Game Night panel: pick who's playing and 3 to 5 games, then a scoreboard that walks
// through them one at a time. Results fill in by themselves from the shared match log when the
// names match; otherwise one tap says who won.
import { sharedName } from './profile.js';
import { localPlayers, pairsFor, gameName, reload } from './stats.js';
import { getNight, saveNight, clearNight, newNight, currentGame, finished, autoResult, scores, leaders, COUCH } from './night.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const CSS = `
#ngbox{position:fixed;inset:0;z-index:21;display:none;place-items:center;background:rgba(5,4,16,.66);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
#ngbox.on{display:grid}
#ngbox .pn{width:min(640px,94vw);max-height:90vh;overflow:auto;padding:22px 24px;background:linear-gradient(160deg,#2a1a5c,#140d33);border-radius:18px;box-shadow:0 0 0 2px rgba(255,255,255,.15),0 30px 60px rgba(0,0,0,.6);color:#fff}
#ngbox h4{margin:0;font-family:'Lilita One',sans-serif;font-weight:400;font-size:30px}
#ngbox h5{margin:18px 0 8px;font-weight:900;font-size:12px;letter-spacing:.22em;text-transform:uppercase;opacity:.65}
#ngbox p.s{margin:4px 0 0;color:rgba(255,255,255,.72);font-weight:700;line-height:1.4}
#ngbox .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#ngbox .x{float:right;position:relative;z-index:2}
#ngbox button{min-height:40px;padding:0 16px;border-radius:10px;border:0;font:900 14px 'Nunito',sans-serif;color:#fff;cursor:pointer;background:rgba(255,255,255,.14)}
#ngbox button:hover,#ngbox button:focus-visible{background:rgba(255,255,255,.24);outline:none}
#ngbox button.go{background:var(--acc,#ffd23f);color:#120a2a}
#ngbox button.go:disabled{opacity:.45;cursor:default}
#ngbox button.pk{display:inline-flex;align-items:center;gap:6px;box-shadow:inset 0 0 0 2px rgba(255,255,255,.18)}
#ngbox button.pk.on{background:#5ee28f;color:#0d2a18;box-shadow:none}
#ngbox button.gm{min-height:52px;flex-direction:column;align-items:flex-start;justify-content:center;line-height:1.1;text-align:left;padding:6px 14px}
#ngbox button.gm small{font-weight:800;font-size:11px;opacity:.65}
#ngbox button.gm.on small{opacity:.8}
#ngbox input{height:40px;padding:0 12px;border-radius:10px;border:0;font:800 16px 'Nunito',sans-serif;color:#120a2a;background:#fff;width:150px}
#ngbox .stand{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
#ngbox .stand div{flex:1;min-width:110px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.07);text-align:center}
#ngbox .stand div.lead{background:rgba(255,210,63,.18);box-shadow:inset 0 0 0 2px #ffd23f}
#ngbox .stand b{display:block;font-family:'Lilita One',sans-serif;font-weight:400;font-size:34px;line-height:1}
#ngbox .stand span{font-weight:900;font-size:14px}
#ngbox .steps{margin-top:14px;display:flex;flex-direction:column;gap:8px}
#ngbox .st{display:grid;grid-template-columns:30px 1fr auto;gap:10px;align-items:center;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.05)}
#ngbox .st .n{font-family:'Lilita One',sans-serif;font-size:20px;opacity:.6;text-align:center}
#ngbox .st .t{font-weight:900;font-size:16px}
#ngbox .st .t small{display:block;font-weight:700;font-size:12px;opacity:.65}
#ngbox .st .r{font-weight:900;font-size:13px;opacity:.85}
#ngbox .st.now{background:rgba(255,210,63,.12);box-shadow:inset 0 0 0 2px rgba(255,210,63,.6)}
#ngbox .st.now .n{opacity:1;color:#ffd23f}
#ngbox .st.done .r{color:#9ff0b0}
#ngbox .ask{margin-top:10px;padding:12px;border-radius:14px;background:rgba(0,0,0,.25)}
#ngbox .ask b{color:#ffd23f}
#ngbox .champ{text-align:center;padding:8px 0 4px}
#ngbox .champ .tr{font-size:64px;line-height:1;animation:ngBounce 1s ease-in-out infinite alternate}
#ngbox .champ h4{font-size:34px;margin-top:6px}
@keyframes ngBounce{to{transform:translateY(-8px) rotate(-4deg)}}
@media (prefers-reduced-motion: reduce){#ngbox .champ .tr{animation:none}}
@media (max-width:520px){#ngbox .pn{padding:18px 16px}#ngbox h4{font-size:26px}#ngbox button.gm{flex:1 1 44%}}
`;

// games: the hub's list (games.json entries); launch(game): go play it
export function mountNight({ games, launch, sound = () => {}, onChange = () => {} }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const box = document.createElement('div'); box.id = 'ngbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Game Night');
  document.body.appendChild(box);
  const playable = () => games.filter((g) => !g.locked);
  const titleOf = (id) => (games.find((g) => g.id === id) || {}).title || gameName(id);
  const emojiOf = (id) => (games.find((g) => g.id === id) || {}).emoji || '🎮';

  // setup choices, kept while the panel is open
  let pick = null;
  function freshPick() {
    const me = sharedName();
    const rival = me && pairsFor(me)[0];
    const other = rival ? (rival.a.toLowerCase() === me.toLowerCase() ? rival.b : rival.a) : null;
    const known = [...new Set([me, other, ...localPlayers().map((p) => p.name)].filter(Boolean))].slice(0, 6);
    const players = [me, other].filter(Boolean);
    const couch = shuffle(playable().filter((g) => COUCH.includes(g.id))).map((g) => g.id);
    return { known, players: players.length ? players : [], games: couch.slice(0, 4), n: 4 };
  }

  function open() { reload(); box.classList.add('on'); render(); }
  function close() { box.classList.remove('on'); onChange(); }
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  // keys typed in the panel stay in the panel (the hub uses arrows, Enter and number keys)
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); e.stopPropagation(); });

  function render() {
    const n = getNight();
    if (!n) return renderSetup();
    if (finished(n)) return renderEnd(n);
    return renderBoard(n);
  }

  // ------------------------------------------------------------ setup
  function renderSetup() {
    pick = pick || freshPick();
    const P = pick;
    const ok = P.players.length >= 1 && P.games.length >= 2;
    box.innerHTML = `<div class="pn">
      <button class="x" data-a="close" aria-label="Close">✕</button>
      <h4>🎉 Game Night</h4>
      <p class="s">A short run of games, one round each, with a running score. Most wins takes the night.</p>
      <h5>Who's playing</h5>
      <div class="row">${[...new Set([...P.known, ...P.players])].map((nm) => `<button class="pk ${P.players.includes(nm) ? 'on' : ''}" data-p="${esc(nm)}">${P.players.includes(nm) ? '✓ ' : ''}${esc(nm)}</button>`).join('')}
        <input id="ngname" maxlength="14" placeholder="Add a name" autocomplete="off"><button data-a="add">Add</button></div>
      <p class="s" style="font-size:13px">Use the same names you type in the games and results fill in by themselves.</p>
      <h5>Games (${P.games.length})</h5>
      <div class="row">${playable().map((g) => `<button class="pk gm ${P.games.includes(g.id) ? 'on' : ''}" data-g="${g.id}"><span>${P.games.includes(g.id) ? `${P.games.indexOf(g.id) + 1}. ` : ''}${g.emoji || ''} ${esc(g.title)}</span><small>${esc(g.players || '')}</small></button>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button data-a="shuffle">🎲 Pick for us</button>${[3, 4, 5].map((k) => `<button class="pk ${P.n === k ? 'on' : ''}" data-n="${k}">${k} games</button>`).join('')}</div>
      <p class="s" style="font-size:13px">Tap games in the order you want to play them. 🎲 picks ones two people can play on one device.</p>
      <div class="row" style="margin-top:16px"><button class="go" data-a="start" ${ok ? '' : 'disabled'}>Start Game Night</button><button data-a="close">Not now</button></div>
      ${ok ? '' : `<p class="s" style="font-size:13px">${P.players.length ? 'Pick at least 2 games.' : 'Add at least one name.'}</p>`}
    </div>`;
    wire({
      close, start: () => { if (!ok) return; sound(); newNight(P.players, P.games); pick = null; render(); onChange(); },
      shuffle: () => { const c = shuffle(playable().filter((g) => COUCH.includes(g.id))).map((g) => g.id); P.games = c.slice(0, P.n); render(); },
      add: () => { const v = box.querySelector('#ngname').value.trim().slice(0, 14); if (v && !P.players.some((x) => x.toLowerCase() === v.toLowerCase())) { P.players.push(v); if (!P.known.includes(v)) P.known.push(v); } render(); box.querySelector('#ngname')?.focus(); },
    });
    const nm = box.querySelector('#ngname');
    nm.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); box.querySelector('[data-a=add]').click(); } });
    box.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { const v = b.dataset.p; P.players = P.players.includes(v) ? P.players.filter((x) => x !== v) : [...P.players, v].slice(0, 8); render(); });
    box.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => { const v = b.dataset.g; P.games = P.games.includes(v) ? P.games.filter((x) => x !== v) : [...P.games, v].slice(0, 6); render(); });
    box.querySelectorAll('[data-n]').forEach((b) => b.onclick = () => { P.n = +b.dataset.n; const c = shuffle(playable().filter((g) => COUCH.includes(g.id) && !P.games.includes(g.id))).map((g) => g.id); P.games = [...P.games, ...c].slice(0, P.n); render(); });
  }

  // ------------------------------------------------------------ scoreboard
  function standHTML(n) {
    const s = scores(n), L = leaders(n);
    return `<div class="stand">${n.players.map((p) => `<div class="${L.names.includes(p) && L.top > 0 ? 'lead' : ''}"><b>${s[p]}</b><span>${L.names.includes(p) && L.top > 0 ? '👑 ' : ''}${esc(p)}</span></div>`).join('')}</div>`;
  }
  const winText = (r) => (!r ? '' : r.skip ? 'skipped' : r.w && r.w.length ? `🏆 ${r.w.map(esc).join(' & ')}` : 'nobody here won');
  function renderBoard(n) {
    const g = currentGame(n), auto = autoResult(n);
    const steps = n.games.map((id, i) => `<div class="st ${i < n.i ? 'done' : i === n.i ? 'now' : ''}"><span class="n">${i + 1}</span><span class="t">${emojiOf(id)} ${esc(titleOf(id))}${i === n.i ? `<small>${esc((games.find((x) => x.id === id) || {}).players || '')}</small>` : ''}</span><span class="r">${i < n.i ? winText(n.results[i]) : i === n.i ? '▶ up now' : ''}</span></div>`).join('');
    let ask;
    if (auto && !auto.unknown && (auto.w.length || auto.l.length)) {
      ask = `<div class="ask">Result in: ${auto.w.length ? `<b>${auto.w.map(esc).join(' & ')}</b> won ${esc(titleOf(g))}` : `nobody here won ${esc(titleOf(g))}`}.
        <div class="row" style="margin-top:8px"><button class="go" data-a="confirm">Next game →</button><span class="s" style="font-weight:700;opacity:.7;font-size:13px">Not right? Tap who won:</span>${n.players.map((p) => `<button class="pk" data-w="${esc(p)}">${esc(p)}</button>`).join('')}</div></div>`;
    } else if (n.stepAt) {
      ask = `<div class="ask">Back from ${esc(titleOf(g))}? Tap who won${auto && auto.unknown ? ' (the game had different names)' : ''}:
        <div class="row" style="margin-top:8px">${n.players.map((p) => `<button class="pk" data-w="${esc(p)}">🏆 ${esc(p)}</button>`).join('')}<button data-a="nobody">The computer won</button><button data-a="skip">Skip this game</button></div></div>`;
    } else ask = '';
    box.innerHTML = `<div class="pn">
      <button class="x" data-a="close" aria-label="Close">✕</button>
      <h4>🎉 Game Night <span style="opacity:.6;font-size:.6em">game ${n.i + 1} of ${n.games.length}</span></h4>
      ${standHTML(n)}
      <div class="steps">${steps}</div>
      <div class="row" style="margin-top:14px"><button class="${n.stepAt ? '' : 'go'}" data-a="play">${n.stepAt ? '↻ Play' : '▶ Play'} ${esc(titleOf(g))}${n.stepAt ? ' again' : ''}</button><button data-a="close">Back to the hub</button></div>
      ${ask}
      <div class="row" style="margin-top:16px;justify-content:flex-end"><button data-a="end" style="opacity:.75">End this Game Night</button></div>
    </div>`;
    const done = (r) => { n.results[n.i] = r; n.i++; n.stepAt = 0; saveNight(n); sound(); render(); onChange(); };
    wire({
      close,
      play: () => { n.stepAt = Date.now(); saveNight(n); const gm = games.find((x) => x.id === g); if (gm) launch(gm); },
      confirm: () => done({ w: auto.w, auto: true }),
      nobody: () => done({ w: [] }),
      skip: () => done({ w: [], skip: true }),
      end: () => { if (n.results.length) { n.games = n.games.slice(0, n.i); saveNight(n); render(); } else { clearNight(); render(); } onChange(); },
    });
    box.querySelectorAll('[data-w]').forEach((b) => b.onclick = () => done({ w: [b.dataset.w] }));
  }

  // ------------------------------------------------------------ the end
  function renderEnd(n) {
    const L = leaders(n), s = scores(n);
    const tie = L.names.length > 1;
    const left = playable().filter((g) => !n.games.includes(g.id) && COUCH.includes(g.id));
    const decider = left.length ? left[Math.floor(Math.random() * left.length)] : null;
    const head = !L.top ? 'Nobody won a game tonight' : tie ? `It's a tie: ${L.names.map(esc).join(' & ')}` : `${esc(L.names[0])} is the Game Night champion!`;
    box.innerHTML = `<div class="pn">
      <button class="x" data-a="close" aria-label="Close">✕</button>
      <div class="champ"><div class="tr">${tie || !L.top ? '🤝' : '🏆'}</div><h4>${head}</h4>
      <p class="s">${n.players.map((p) => `${esc(p)} ${s[p]}`).join(' · ')}</p></div>
      <div class="steps">${n.games.map((id, i) => `<div class="st done"><span class="n">${i + 1}</span><span class="t">${emojiOf(id)} ${esc(titleOf(id))}</span><span class="r">${winText(n.results[i])}</span></div>`).join('')}</div>
      <div class="row" style="margin-top:16px">${tie && decider ? `<button class="go" data-a="decider">Play a decider: ${decider.emoji || ''} ${esc(decider.title)}</button>` : ''}<button class="${tie && decider ? '' : 'go'}" data-a="again">New Game Night</button><button data-a="close">Close</button></div>
    </div>`;
    wire({
      close: () => { if (!tie || !decider) clearNight(); close(); },
      again: () => { clearNight(); pick = null; render(); onChange(); },
      decider: () => { n.games.push(decider.id); saveNight(n); render(); onChange(); },
    });
  }

  function wire(acts) {
    box.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => { const f = acts[b.dataset.a]; if (f) f(); });
  }

  // a running night opens its scoreboard when you come back to the hub
  const n = getNight();
  if (n && !finished(n) && (/[?&]night/.test(location.search) || n.stepAt)) open();
  else if (n && finished(n) && /[?&]night/.test(location.search)) open();
  if (/[?&]night/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
  return { open, close, isOpen: () => box.classList.contains('on'), state: getNight, label: () => { const x = getNight(); return !x ? '🎉 Game Night' : finished(x) ? '🎉 Game Night: results' : `🎉 Game Night · ${x.i + 1} of ${x.games.length}`; } };
}
