// The hub's "Play offline" panel: one tap downloads every game so they work with no internet,
// shows what is stored per game, and walks through Add to Home Screen. Logic: shared/offline.js.
import * as off from './offline.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
#offbox{position:fixed;inset:0;z-index:20;display:none;place-items:center;background:rgba(5,4,16,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
#offbox.on{display:grid}
#offbox .pn{width:min(560px,94vw);max-height:88vh;max-height:88dvh;overflow:auto;padding:22px 24px;background:linear-gradient(160deg,#241a52,#140d33);border-radius:18px;box-shadow:0 0 0 2px rgba(255,255,255,.15),0 30px 60px rgba(0,0,0,.6);color:#fff;-webkit-overflow-scrolling:touch}
#offbox h4{margin:0;font-family:'Lilita One',sans-serif;font-weight:400;font-size:28px}
#offbox h5{margin:18px 0 8px;font-weight:900;font-size:12px;letter-spacing:.22em;text-transform:uppercase;opacity:.65}
#offbox .lead{margin:8px 0 0;font-weight:800;font-size:16px;line-height:1.35}
#offbox .lead.ok{color:#9ff0b0}
#offbox p.s{margin:6px 0 0;color:rgba(255,255,255,.72);font-weight:700;font-size:14px;line-height:1.4}
#offbox button{height:40px;padding:0 16px;border-radius:10px;border:0;font:900 14px 'Nunito',sans-serif;color:#fff;cursor:pointer;background:rgba(255,255,255,.14)}
#offbox button:hover,#offbox button:focus-visible{background:rgba(255,255,255,.24);outline:none}
#offbox button.go{display:block;width:100%;height:58px;margin-top:16px;font-size:19px;background:var(--acc,#ffd23f);color:#120a2a;box-shadow:0 5px 0 rgba(0,0,0,.3)}
#offbox button.go:disabled{opacity:.6;cursor:default}
#offbox button.go.done{background:#3ddc84}
#offbox .warn+button.go{background:rgba(255,255,255,.14);color:#fff;height:46px;font-size:15px;box-shadow:none}
#offbox .x{float:right}
#offbox .bar{height:12px;border-radius:6px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:12px}
#offbox .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ffd23f,#ff3d6e);transition:width .2s}
#offbox .pg{font-weight:800;font-size:13px;opacity:.8;margin-top:6px;min-height:1em}
#offbox .pg.bad{color:#ff9db0;opacity:1}
#offbox ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:6px}
#offbox li{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.06);font-weight:800;font-size:14px}
#offbox li span{opacity:.6;font-size:12.5px;white-space:nowrap}
#offbox li.ok{background:rgba(61,220,132,.14)}
#offbox li.ok b::before{content:'✓ ';color:#3ddc84}
#offbox ol{margin:0;padding-left:22px;font-weight:700;font-size:14.5px;line-height:1.5}
#offbox ol li{display:list-item;background:none;padding:2px 0;font-size:14.5px}
#offbox .warn{margin-top:12px;padding:10px 12px;border-radius:12px;background:rgba(255,200,61,.14);box-shadow:inset 0 0 0 2px rgba(255,200,61,.35);font-weight:800;font-size:14px;line-height:1.4}
#offbox .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
#offbox .tiny{font-weight:700;font-size:12px;opacity:.55;margin-top:10px}
#offpill{position:fixed;left:50%;transform:translateX(-50%);top:calc(max(18px, env(safe-area-inset-top)) + 52px);z-index:6;display:flex;align-items:center;gap:8px;height:38px;padding:0 6px 0 14px;border-radius:999px;border:0;cursor:pointer;color:#120a2a;
  background:linear-gradient(160deg,#fff3a8,#ffd23f);box-shadow:0 6px 18px rgba(0,0,0,.35);font:900 14px 'Nunito',sans-serif;white-space:nowrap}
#offpill i{font-style:normal;display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:rgba(18,10,42,.14);font-size:13px}
@media (max-width:760px) and (orientation:portrait){#offpill{top:calc(max(14px, env(safe-area-inset-top)) + 58px);height:30px;gap:6px;padding:0 4px 0 11px;font-size:12.5px}#offpill i{width:22px;height:22px;font-size:11px}}
@media (max-height:460px) and (orientation:landscape){#offpill{top:auto;bottom:10px;left:auto;right:12px;transform:none;height:32px;font-size:12.5px}}
@media (max-width:480px){#offbox ul{grid-template-columns:1fr}#offbox .pn{padding:18px 16px}}
`;

export function mountOffline({ games = [], sound = () => {}, onStatus = () => {} } = {}) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const box = document.createElement('div'); box.id = 'offbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Play offline');
  document.body.appendChild(box);
  let man = null, stat = null, busy = false, prog = null, err = '', installEvt = null;
  let auto = null, checked = 0; // the service worker's own background update (sw.js): running progress, last check time

  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (isOpen()) render(); });

  const names = Object.fromEntries(games.map((g) => [g.path.replace(/\/$/, ''), g.title]));
  async function refresh() {
    if (!off.supported()) { stat = null; onStatus(null); return; }
    try { man = await off.loadManifest(); stat = await off.status(man); }
    catch (e) {
      // offline and the list itself is not stored: nothing downloaded yet
      man = null; stat = null;
    }
    onStatus(stat);
    if (isOpen()) render();
  }

  function gameReady(dir) {
    if (!stat) return false;
    const g = stat.groups[dir], c = stat.groups.core;
    return g && c && g.have === g.files && c.have === c.files;
  }

  function render() {
    const online = navigator.onLine !== false;
    const ios = off.isIOS(), app = off.standalone();
    let lead = '', cls = '', btn = '', btnDis = false, btnCls = '';
    const need = stat ? stat.totalBytes - stat.haveBytes : 0;
    if (!off.supported()) {
      lead = 'This browser cannot store the games for offline play. Try Safari or Chrome.'; btnDis = true; btn = 'Not available here';
    } else if (busy) {
      lead = 'Downloading every game to this device…'; btn = 'Downloading…'; btnDis = true;
    } else if (auto && stat && stat.have > 0) {
      lead = `Updating by itself to the newest version… ${auto.done} of ${auto.total} changed files. You can close this and keep playing.`;
      btn = 'Updating automatically…'; btnDis = true;
    } else if (stat && stat.ready) {
      lead = `✓ Up to date. All ${games.length} games are stored on this device (${off.mb(stat.totalBytes)}) and update by themselves whenever you are online.`; cls = 'ok';
      btn = '✓ Up to date'; btnCls = 'done'; btnDis = true;
    } else if (stat && stat.have > 0) {
      lead = online ? `An update (${off.mb(need)}) is on its way and downloads by itself. Tap to get it right now.` : 'You are offline. Games marked ✓ below are stored and playable.';
      btn = online ? `Update (${off.mb(need)})` : 'Needs internet to download'; btnDis = !online;
    } else if (stat) {
      lead = `Store every game on this device (${off.mb(stat.totalBytes)}) so they all work with no internet, like on a plane.`;
      btn = online ? `Download all games (${off.mb(stat.totalBytes)})` : 'Needs internet to download'; btnDis = !online;
    } else {
      lead = online ? 'Could not read the game list. Check your connection and try again.' : 'You are offline and nothing has been downloaded on this device yet.';
      btn = 'Try again'; btnDis = !online;
    }
    const pr = prog || (auto && stat && stat.have > 0 ? auto : null);
    const pct = pr && pr.totalBytes ? Math.round((pr.bytes / pr.totalBytes) * 100) : (stat ? Math.round((stat.haveBytes / Math.max(1, stat.totalBytes)) * 100) : 0);
    const pgText = err ? esc(err) : busy && prog ? `${prog.done} of ${prog.total} files · ${off.mb(prog.bytes)} of ${off.mb(prog.totalBytes)}. Keep this screen open.` : '';

    const list = stat ? games.map((g) => {
      const dir = g.path.replace(/\/$/, '');
      const s = stat.groups[dir];
      if (!s) return '';
      return `<li class="${gameReady(dir) ? 'ok' : ''}"><b>${esc(g.title)}</b><span>${off.mb(s.bytes)}</span></li>`;
    }).join('') : '';

    const iosFirst = ios && !app && !(stat && stat.ready) && !busy; // on iPhone, installing comes first
    let home = '';
    if (!app) {
      if (ios) {
        home = `<h5>Get the app (iPhone / iPad)</h5>
          <ol>
            <li>In Safari, tap <b>Share</b> (the square with the arrow) and then <b>Add to Home Screen</b>.</li>
            <li>Open <b>Game Night</b> from the new Home Screen icon and tap <b>Download all games</b> there.</li>
            <li>Test it: turn on <b>Airplane Mode</b>, open the icon, start a game against bots.</li>
          </ol>
          <div class="warn">Do the download inside the Home Screen app. iPhone keeps its files apart from Safari's, and it also keeps them longer.</div>`;
      } else {
        home = `<h5>Before the flight</h5>
          <ol>
            <li>Tap <b>Download all games</b> above while you have internet.</li>
            <li>Optional: install it as an app${installEvt ? ' with the button below' : ' (Safari on Mac: File › Add to Dock. Chrome: the install icon in the address bar)'}.</li>
            <li>Test it: turn off Wi-Fi, open this page again, start a game against bots.</li>
          </ol>
          ${installEvt ? '<div class="row"><button id="off-inst">Install Game Night as an app</button></div>' : ''}`;
      }
    } else {
      home = `<h5>Before the flight</h5><ol><li>Download above while you have internet.</li><li>Test it: turn on Airplane Mode, open Game Night, start a game against bots.</li></ol>`;
    }

    box.innerHTML = `<div class="pn">
      <button class="x" id="off-x" aria-label="Close">✕</button>
      <h4>${app ? '✈️ Play offline' : '📲 Get the app · play offline'}</h4>
      <p class="lead ${cls}">${lead}</p>
      ${iosFirst ? home : ''}
      <button class="go ${btnCls}" id="off-go" ${btnDis ? 'disabled' : ''}>${iosFirst && !btnDis ? 'Or download here in Safari' : btn}</button>
      ${busy || err || (auto && stat && stat.have) || (stat && stat.have && !stat.ready) ? `<div class="bar"><i style="width:${pct}%"></i></div><div class="pg ${err ? 'bad' : ''}">${pgText}</div>` : ''}
      ${iosFirst ? '' : home}
      <h5>What works offline</h5>
      <p class="s">Everything except online rooms: bots and CPUs, split screen, pass and play, Crown Snatch puzzles, Watch bots and the soundtracks. Online play needs internet and will say so.</p>
      ${list ? `<h5>Games on this device</h5><ul>${list}</ul>` : ''}
      <p class="tiny">${stat && stat.when ? 'Last updated ' + new Date(stat.when).toLocaleString() + '. ' : ''}${checked ? 'Last checked for updates ' + new Date(checked).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '. ' : ''}Once downloaded, new versions arrive by themselves whenever you are online, with nothing to tap.${off.standalone() ? '' : ' (The Home Screen app downloads everything on its own.)'}
        ${stat && stat.have ? ' <a href="#" id="off-rm" style="color:inherit">Remove the download</a>' : ''}</p>
    </div>`;
    box.querySelector('#off-x').onclick = close;
    const go = box.querySelector('#off-go');
    if (go && !btnDis) go.onclick = () => { sound(); stat ? start() : refresh(); };
    const inst = box.querySelector('#off-inst');
    if (inst) inst.onclick = async () => { const e = installEvt; installEvt = null; try { await e.prompt(); } catch (x) { /* ignore */ } render(); };
    const rm = box.querySelector('#off-rm');
    if (rm) rm.onclick = async (e) => { e.preventDefault(); if (busy) return; await off.removeAll(); await refresh(); };
  }

  async function start({ quiet = false } = {}) {
    if (busy) return;
    busy = true; err = ''; prog = null;
    if (!quiet) render();
    let last = 0;
    try {
      await off.downloadAll((p) => {
        prog = p;
        const t = performance.now();
        if (isOpen() && (t - last > 150 || p.done === p.total)) { last = t; render(); }
      }, { man });
    } catch (e) { err = e.message || String(e); }
    busy = false; prog = null;
    await refresh();
    if (!quiet || isOpen()) render();
  }

  // "Get the app" pill on the hub until it is installed (Home Screen / Dock) or downloaded
  const pill = document.createElement('button'); pill.id = 'offpill'; pill.type = 'button'; pill.hidden = true;
  pill.innerHTML = '📲 Get the app · works offline <i aria-label="Dismiss">✕</i>';
  document.body.appendChild(pill);
  const PILL_KEY = 'gn.offpill.hide';
  const showPill = () => {
    let hidden = false; try { hidden = localStorage.getItem(PILL_KEY) === '1'; } catch (e) { /* ignore */ }
    // installed or downloaded once = done for good on this device (no nagging after an update
    // briefly makes the stored copy incomplete)
    if (!hidden && (off.standalone() || (stat && stat.ready))) { hidden = true; try { localStorage.setItem(PILL_KEY, '1'); } catch (e) { /* ignore */ } }
    pill.hidden = hidden || !off.supported() || navigator.onLine === false;
  };
  pill.addEventListener('click', (e) => {
    if (e.target.tagName === 'I') { try { localStorage.setItem(PILL_KEY, '1'); } catch (x) { /* ignore */ } pill.hidden = true; return; }
    sound(); open();
  });
  const onStatus0 = onStatus; onStatus = (s) => { showPill(); onStatus0(s); };

  function open() { box.classList.add('on'); render(); refresh(); off.autoSync({ force: true }); }
  function close() { box.classList.remove('on'); sound(); }
  function isOpen() { return box.classList.contains('on'); }
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  addEventListener('keydown', (e) => { if (isOpen() && e.key === 'Escape') { e.stopPropagation(); close(); } }, true);
  addEventListener('online', () => { refresh(); });
  addEventListener('offline', () => { if (isOpen()) render(); });

  // Keeping the stored copy current is the service worker's job (sw.js, asked by shared/safety.js
  // on every page): it keeps going when you leave the hub for a game. This panel just shows it.
  let refreshT = 0;
  addEventListener('gn-sync', (e) => {
    const d = e.detail || {};
    if (d.state === 'running') { auto = d; if (isOpen()) render(); return; }
    if (!d.final) return;
    auto = null;
    if (d.state !== 'offline' && d.state !== 'busy' && d.state !== 'fresh') checked = Date.now();
    clearTimeout(refreshT); refreshT = setTimeout(refresh, 200);
  });
  refresh();

  return { open, close, isOpen, refresh };
}
