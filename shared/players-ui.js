// The hub's player panel and rivalry card: switch who's playing, see your record in every game,
// every head-to-head, and move a profile to another device with a transfer code.
import { sharedName, setSharedName } from './profile.js';
import * as watch from './matchsync.js';
import { profile, localPlayers, pairsFor, gameName, exportCode, importCode, keyOf, reload, timeFor, timeText, guestMatches, GUEST } from './stats.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (w, p) => (p ? Math.round((w / p) * 100) + '%' : '–');
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 1.5) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

const CSS = `
#rvcard{position:fixed;right:4vw;top:84px;z-index:4;width:300px;padding:14px 16px 12px;border-radius:16px;cursor:pointer;color:#fff;text-align:left;border:0;font:inherit;
  background:rgba(10,8,30,.6);box-shadow:inset 0 0 0 2px rgba(255,255,255,.14),0 14px 30px rgba(0,0,0,.35);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:background .15s,transform .15s}
#rvcard:hover,#rvcard:focus-visible{background:rgba(30,24,70,.75);outline:none;transform:translateY(-1px)}
#rvcard .h{font-weight:900;font-size:11px;letter-spacing:.24em;text-transform:uppercase;opacity:.6;display:flex;justify-content:space-between}
#rvcard .vs{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;margin:8px 0 4px}
#rvcard .vs b{font-family:'Lilita One',sans-serif;font-weight:400;font-size:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#rvcard .vs b:last-child{text-align:right}
#rvcard .sc{font-family:'Lilita One',sans-serif;font-size:30px;letter-spacing:.04em;color:var(--acc,#ffd23f);text-shadow:0 2px 0 rgba(0,0,0,.4)}
#rvcard .ln{font-weight:700;font-size:13px;opacity:.8;margin-top:2px}
#rvcard .gm{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
#rvcard .gm span{font-weight:800;font-size:11.5px;padding:3px 8px;border-radius:6px;background:rgba(255,255,255,.1)}
#plbox{position:fixed;inset:0;z-index:20;display:none;place-items:center;background:rgba(5,4,16,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
#plbox.on{display:grid}
#plbox .pn{width:min(620px,94vw);max-height:88vh;overflow:auto;padding:22px 24px;background:linear-gradient(160deg,#241a52,#140d33);border-radius:18px;box-shadow:0 0 0 2px rgba(255,255,255,.15),0 30px 60px rgba(0,0,0,.6);color:#fff}
#plbox h4{margin:0;font-family:'Lilita One',sans-serif;font-weight:400;font-size:28px}
#plbox h5{margin:18px 0 8px;font-weight:900;font-size:12px;letter-spacing:.22em;text-transform:uppercase;opacity:.65}
#plbox p.s{margin:4px 0 0;color:rgba(255,255,255,.7);font-weight:700}
#plbox .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#plbox input,#plbox textarea{width:100%;height:46px;padding:0 14px;border-radius:12px;border:0;font:800 18px 'Nunito',sans-serif;color:#120a2a;background:#fff;outline:3px solid transparent}
#plbox textarea{height:70px;padding:10px 12px;font:700 12px ui-monospace,monospace;resize:none}
#plbox input:focus,#plbox textarea:focus{outline-color:var(--acc,#ffd23f)}
#plbox button{height:40px;padding:0 16px;border-radius:10px;border:0;font:900 14px 'Nunito',sans-serif;color:#fff;cursor:pointer;background:rgba(255,255,255,.14)}
#plbox button:hover,#plbox button:focus-visible{background:rgba(255,255,255,.24);outline:none}
#plbox button.go{background:var(--acc,#ffd23f);color:#120a2a}
#plbox button.who{display:inline-flex;gap:8px;align-items:center}
#plbox button.who.me{box-shadow:inset 0 0 0 2px var(--acc,#ffd23f)}
#plbox table{width:100%;border-collapse:collapse;font-weight:800;font-size:14px}
#plbox td,#plbox th{padding:6px 8px;text-align:right;border-bottom:1px solid rgba(255,255,255,.08)}
#plbox td:first-child,#plbox th:first-child{text-align:left}
#plbox th{font-size:11px;letter-spacing:.14em;text-transform:uppercase;opacity:.6}
#plbox .pr{padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.06);margin-bottom:8px}
#plbox .pr .t{display:flex;justify-content:space-between;font-weight:900;font-size:16px}
#plbox .pr .t span{color:var(--acc,#ffd23f)}
#plbox .pr .d{font-weight:700;font-size:12.5px;opacity:.75;margin-top:3px}
#plbox .x{float:right}
#plbox h4 .in{display:inline-block;vertical-align:middle;margin-left:10px;padding:4px 10px;border-radius:999px;font:900 11px 'Nunito',sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#0b2a14;background:#7be495}
#plbox .kept{margin-top:10px;padding:9px 12px;border-radius:12px;font-weight:800;font-size:13.5px;color:#120a2a;background:var(--acc,#ffd23f)}
#plbox .msg{font-weight:800;font-size:13px;margin-top:6px;min-height:1em;color:#9ff0b0}
#plbox .msg.bad{color:#ff9db0}
@media (max-width:760px) and (orientation:portrait){#rvcard{position:relative;right:auto;top:auto;width:auto;margin:16px 18px 0}}
@media (max-height:460px) and (orientation:landscape){#rvcard{display:none}}
@media (max-width:1100px) and (min-width:761px){#rvcard{width:250px}}
@media (max-height:640px) and (min-width:761px){#rvcard .gm{display:none}}
`;

// what the card says about one pair, from me's side when I'm in it
function side(r, me) {
  const k = keyOf(me);
  const flip = k && keyOf(r.b) === k;
  return flip ? { me: r.b, them: r.a, mine: r.all[1], theirs: r.all[0], gi: (g) => [g[1], g[0]], meIdx: 1 } : { me: r.a, them: r.b, mine: r.all[0], theirs: r.all[1], gi: (g) => g, meIdx: 0 };
}
function lastLine(r) {
  if (!r.last) return '';
  const who = r.last.w ? r.b : r.a;
  const st = r.streak && r.streak.n >= 2 ? ` · ${r.streak.n} in a row` : '';
  return `Last: ${esc(who)} won ${esc(gameName(r.last.g))} · ${ago(r.last.at)}${st}`;
}

export function mountPlayers({ onChange = () => {}, sound = () => {} } = {}) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const card = document.createElement('button'); card.id = 'rvcard'; card.type = 'button'; card.hidden = true;
  const box = document.createElement('div'); box.id = 'plbox';
  document.body.append(card, box);
  // phones in portrait scroll the hub: put the card in the flow under the hero instead
  const hero = document.getElementById('hero');
  const placeCard = () => {
    const portrait = matchMedia('(max-width: 760px) and (orientation: portrait)').matches;
    if (portrait && hero && card.previousElementSibling !== hero) hero.after(card);
    else if (!portrait && card.previousElementSibling === hero) document.body.append(card);
  };
  addEventListener('resize', placeCard); placeCard();

  function renderCard() {
    const me = sharedName();
    const r = pairsFor(me)[0];
    if (!r) { card.hidden = true; return; }
    card.hidden = false;
    const s = side(r, me);
    const games = Object.entries(r.g).map(([g, v]) => [g, s.gi(v)]).sort((x, y) => (y[1][0] + y[1][1]) - (x[1][0] + x[1][1])).slice(0, 4);
    card.innerHTML = `<div class="h"><span>Rivalry</span><span>${pairsFor(me).length > 1 ? `${pairsFor(me).length} rivals ›` : 'All games ›'}</span></div>
      <div class="vs"><b>${esc(s.me)}</b><span class="sc">${s.mine} – ${s.theirs}</span><b>${esc(s.them)}</b></div>
      <div class="ln">${lastLine(r)}</div>
      <div class="gm">${games.map(([g, v]) => `<span>${esc(gameName(g))} ${v[0]}–${v[1]}</span>`).join('')}</div>`;
    card.setAttribute('aria-label', `Rivalry: ${s.me} ${s.mine}, ${s.them} ${s.theirs}. Open players`);
  }
  card.addEventListener('click', () => { sound(); open('rivals'); });

  let msg = '';
  function open(focus) {
    reload();
    const me = sharedName();
    const p = me && profile(me);
    const others = localPlayers().filter((x) => keyOf(x.name) !== keyOf(me));
    const games = p ? Object.entries(p.games).sort((a, b) => b[1].p - a[1].p) : [];
    const pairs = pairsFor(me);
    const time = timeFor(me || GUEST);
    // games with play time but no finished match yet still get a row
    for (const g of Object.keys(time.games)) if (me && !games.some(([id]) => id === g)) games.push([g, { p: 0, w: 0, best: 0 }]);
    const kept = !me ? guestMatches() : 0;
    const keptBits = [kept ? `${kept} match${kept === 1 ? '' : 'es'}` : '', !me && time.total >= 60 ? timeText(time.total) + ' of play time' : ''].filter(Boolean).join(' and ');
    box.innerHTML = `<div class="pn" role="dialog" aria-label="${me ? 'Players' : 'Sign in'}">
      <button class="x" id="pl-x" aria-label="Close">✕</button>
      <h4>${me ? `${esc(me)}<span class="in">Signed in</span>` : 'Sign in'}</h4>
      <p class="s">${me ? `${timeText(time.total)} played${p ? ` · ${p.p} match${p.p === 1 ? '' : 'es'} · ${p.w} win${p.w === 1 ? '' : 's'}${p.best >= 2 ? ` · best streak ${p.best}` : ''}` : ''}` : 'Type a username. No password. Your play time and wins in every game are saved under it on this device.'}</p>
      ${keptBits ? `<div class="kept">${keptBits} already played here will go to your name.</div>` : ''}
      ${me ? '' : `<form id="pl-f" class="row" style="margin-top:12px"><input id="pl-n" maxlength="14" autocomplete="nickname" autocapitalize="words" enterkeyhint="go" placeholder="Username" style="flex:1;min-width:180px"><button class="go" id="pl-ok">Sign in</button></form>`}
      ${others.length ? `<h5>${me ? 'Switch player' : 'Played here before'}</h5><div class="row">${others.map((o) => `<button class="who" data-who="${esc(o.name)}">${esc(o.name)}${o.p ? ` <small style="opacity:.6">${o.p} played</small>` : ''}</button>`).join('')}</div>` : ''}
      ${me ? `<h5>Someone else playing?</h5><form id="pl-f" class="row"><input id="pl-n" maxlength="14" autocomplete="off" autocapitalize="words" enterkeyhint="go" placeholder="Their username" style="flex:1;min-width:180px"><button id="pl-ok">Sign in</button></form>` : ''}
      ${pairs.length ? `<h5 id="pl-rv">Rivalries</h5>${pairs.map((r) => {
        const s = side(r, me);
        const gl = Object.entries(r.g).map(([g, v]) => { const x = s.gi(v); return `${esc(gameName(g))} ${x[0]}–${x[1]}`; }).join(' · ');
        return `<div class="pr"><div class="t">${esc(s.me)} vs ${esc(s.them)} <span>${s.mine} – ${s.theirs}</span></div><div class="d">${gl}</div><div class="d">${lastLine(r)}</div></div>`;
      }).join('')}` : `<h5>Rivalries</h5><p class="s">Play anyone, on this device or online, and your head-to-head record shows up here.</p>`}
      ${games.length ? `<h5>Your games</h5><table><tr><th>Game</th><th>Time</th><th>Played</th><th>Won</th><th>Win rate</th></tr>${games.map(([g, s]) => `<tr><td>${esc(gameName(g))}</td><td>${time.games[g] ? timeText(time.games[g]) : '–'}</td><td>${s.p}</td><td>${s.w}</td><td>${pct(s.w, s.p)}</td></tr>`).join('')}</table>` : ''}
      <h5>Move to another device</h5>
      <p class="s">Copy your code here, then paste it on the other device’s Players panel. Bringing a code over twice is safe.</p>
      <div class="row" style="margin-top:8px">${me && p ? '<button id="pl-copy">Copy my code</button>' : ''}<button id="pl-paste">Paste a code</button></div>
      <div id="pl-imp" hidden style="margin-top:8px"><textarea id="pl-code" placeholder="GN1.…"></textarea><div class="row" style="margin-top:8px"><button class="go" id="pl-load">Load profile</button></div></div>
      <div class="msg" id="pl-msg"></div>
      <h5>Let Claude watch</h5>
      <div id="pl-watch"></div>
    </div>`;
    box.classList.add('on');
    const $ = (s) => box.querySelector(s);
    const say = (t, bad) => { const m = $('#pl-msg'); m.textContent = t; m.classList.toggle('bad', !!bad); };
    if (msg) { say(msg); msg = ''; }
    $('#pl-x').onclick = close;
    $('#pl-f').onsubmit = (e) => { e.preventDefault(); const v = $('#pl-n').value.trim(); if (!v) return;
      setSharedName(v);
      if (keyOf(sharedName()) !== keyOf(v)) { say('Pick a different username: that one is used for guests.', true); return; }
      msg = `Signed in as ${sharedName()}.`; sound(); changed(); open(); };
    box.querySelectorAll('[data-who]').forEach((b) => b.addEventListener('click', () => { setSharedName(b.dataset.who); msg = `Signed in as ${sharedName()}.`; sound(); changed(); open(); }));
    if ($('#pl-copy')) $('#pl-copy').onclick = async () => {
      const code = exportCode(me);
      try { await navigator.clipboard.writeText(code); say('Code copied. Paste it on your other device.'); }
      catch (e) { $('#pl-imp').hidden = false; $('#pl-code').value = code; $('#pl-code').select(); say('Copy the code from the box above.'); }
    };
    $('#pl-paste').onclick = async () => {
      $('#pl-imp').hidden = false;
      try { const t = await navigator.clipboard.readText(); if (/^GN1\./.test(t.trim())) $('#pl-code').value = t.trim(); } catch (e) { /* paste by hand */ }
      $('#pl-code').focus();
    };
    $('#pl-load').onclick = () => {
      try { const n = importCode($('#pl-code').value); setSharedName(n); msg = `Loaded ${n}'s profile.`; sound(); changed(); open(); }
      catch (e) { say(e.message, true); }
    };
    // "Let Claude watch": the owner's switch for sending finished matches to their private drop box (shared/matchsync.js)
    const drawWatch = (note, bad) => {
      const w = $('#pl-watch'), on = watch.isOn(), last = watch.lastSent();
      if (!watch.ready()) { w.innerHTML = '<p class="s">Not set up yet.</p>'; return; }
      w.innerHTML = on
        ? `<p class="s" style="color:#9ff0b0">On for this device. Each match you finish here is sent to Claude after it ends${last ? `. Last sent: ${esc(gameName(last.game))}, ${ago(last.at)}` : ''}.</p><div class="row" style="margin-top:8px"><button id="pl-woff">Turn off</button></div>`
        : `<p class="s">Off. Nothing leaves this device. The site owner can turn it on with their code.</p><form id="pl-wf" class="row" style="margin-top:8px"><input id="pl-wc" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="Owner's code" style="flex:1;min-width:180px"><button id="pl-won">Turn on</button></form>`;
      if (note) { const m = document.createElement('div'); m.className = 'msg' + (bad ? ' bad' : ''); m.textContent = note; w.appendChild(m); }
      if (on) $('#pl-woff').onclick = () => { watch.turnOff(); sound(); drawWatch('Turned off.'); };
      else $('#pl-wf').onsubmit = async (e) => { e.preventDefault(); const ok = await watch.turnOn($('#pl-wc').value); sound(); drawWatch(ok ? '' : 'That code is not right.', !ok); };
    };
    drawWatch(focus === 'watch-on' ? 'Turned on.' : focus === 'watch-bad' ? 'That link did not work. Type the code here.' : '', focus === 'watch-bad');
    if (focus && focus.startsWith('watch')) $('#pl-watch').scrollIntoView({ block: 'center' });
    else if (focus === 'rivals' && $('#pl-rv')) $('#pl-rv').scrollIntoView({ block: 'start' });
    else if (!me) setTimeout(() => $('#pl-n').focus(), 30);
  }
  function close() { box.classList.remove('on'); }
  function changed() { renderCard(); onChange(); }
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.classList.contains('on')) { e.stopPropagation(); close(); } }, true);
  addEventListener('storage', (e) => { if (e.key === 'gn.stats.v1' || e.key === 'bbp.profile.v1') { reload(); renderCard(); onChange(); } });
  addEventListener('pageshow', () => { reload(); renderCard(); onChange(); });
  renderCard();
  return { open, close, isOpen: () => box.classList.contains('on'), refresh: renderCard };
}
