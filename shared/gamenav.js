// One Home button, in the same place in every game. Loaded by shared/boot.js on every game page,
// so games need no tags of their own.
//
// A round "Home" button sits in the top-left corner (inside the iPhone safe area) whenever a menu
// is up: the title screen, setup / lobby screens, the pause menu and results. It hides while a
// match is being played, so it never covers the game. Tapping it goes back to the Game Night hub;
// during a match (paused, or on a screen after one started) the first tap turns it into
// "Leave?" and a second tap within 3 seconds leaves, so a stray tap never throws a match away.
//
// How it tells "a menu is up" without help from the game: a visible menu root (#screen, #pause,
// .overlay, .modal) holding a visible button outside the HUD / touch controls. A game that needs
// to say more sets window.GN_NAV = { playing: () => bool } (true = hide the button).
(function () {
  if (window.__gnNav) return; window.__gnNav = true;
  const here = (document.currentScript && document.currentScript.src) || location.href;
  const hub = new URL('../', new URL('.', here)).href; // shared/ lives in the site root
  const B = window.BRAND, id = B && B.current ? B.current() : '';
  document.documentElement.dataset.gnGame = id || '';

  const css = document.createElement('style');
  css.textContent = `
#gn-home{position:fixed;z-index:2147470000;top:calc(10px + env(safe-area-inset-top,0px));left:calc(10px + env(safe-area-inset-left,0px));
  display:flex;align-items:center;gap:7px;height:44px;min-width:44px;padding:0 15px 0 11px;border-radius:22px;border:0;cursor:pointer;
  background:rgba(12,10,30,.72);color:#fff;font:800 15px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.01em;
  box-shadow:inset 0 0 0 2px rgba(255,255,255,.28),0 4px 16px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);
  touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:opacity .18s,transform .12s,background .15s;text-decoration:none}
#gn-home svg{width:21px;height:21px;flex:none}
#gn-home:hover{background:rgba(30,26,60,.85)}
#gn-home:active{transform:scale(.94)}
#gn-home:focus-visible{outline:3px solid var(--gn-acc,#ffd23f);outline-offset:2px}
#gn-home.off{opacity:0;pointer-events:none}
/* same spot in every game, whatever the game's own button styles say */
#gn-home{margin:0!important;transform-origin:0 0}
#gn-home.ask{background:#e8264f;box-shadow:inset 0 0 0 2px rgba(255,255,255,.5),0 4px 18px rgba(232,38,79,.5)}
@media (max-width:420px),(max-height:420px){#gn-home{height:40px;padding:0 12px 0 9px;font-size:14px}}
#gn-home.mini{width:40px;min-width:40px;padding:0;justify-content:center}#gn-home.mini span{display:none}#gn-home.mini.ask{width:auto;padding:0 12px 0 9px}#gn-home.mini.ask span{display:inline}
/* the games' own small "All games" links are replaced by this one button */
a.fe-back[href="../"],.foot>a[href="../"]:only-child,a.hub[href="../"],a.chip.back[href="../"]{display:none!important}
/* title screens: the logo column starts below the button */
@media not all and (max-width:760px) and (orientation:portrait){.fe-tl{top:calc(50% + 26px)}}
@media (max-height:520px) and (orientation:landscape){.fe-tl{max-height:calc(100% - 70px)!important}}
`;
  (document.head || document.documentElement).appendChild(css);

  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'gn-home'; btn.className = 'off';
  btn.setAttribute('aria-label', 'Home: back to all games');
  const HOUSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.2 12 4l9 7.2"/><path d="M5.5 9.6V20h4.6v-5.4h3.8V20h4.6V9.6"/></svg>';
  const label = (t) => { btn.innerHTML = HOUSE + '<span>' + t + '</span>'; };
  label('Home');
  if (B && B.games && B.games[id]) btn.style.setProperty('--gn-acc', B.games[id].accent);

  const vis = (e) => {
    if (!e || !e.isConnected) return false;
    if (e.checkVisibility) { if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; }
    else { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return false; }
    if (e.classList.contains('hidden') || e.hidden) return false;
    const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0;
  };
  const NOT = '#hud,.hud,#touch,#spec-bar,#ctl-panel,#gn-go,#gn-tpause,#gn-home,#fe-boot,#fe-lock';
  const ROOTS = '#screen,#pause,.overlay,.modal';
  const menuUp = () => {
    for (const r of document.querySelectorAll(ROOTS)) {
      if (r.closest(NOT) || !vis(r)) continue;
      for (const b of r.querySelectorAll('button,a[href],[role=button],input,select')) {
        if (!b.closest(NOT) && vis(b)) return true;
      }
    }
    return false;
  };
  const playing = () => {
    if (document.pointerLockElement) return true;
    try { if (window.GN_NAV && window.GN_NAV.playing && window.GN_NAV.playing()) return true; } catch (e) { /* ignore */ }
    return false;
  };
  const onTitle = () => !!document.querySelector('.fe-title,.fe-tl,.scr-title') && [...document.querySelectorAll('.fe-title,.fe-tl,.scr-title')].some(vis);

  // Keep the corner clear: a heading, logo or back button that a menu draws under the button is
  // nudged right (or down, in a narrow column) by just enough. Checked only while a menu is up.
  const ROW_MAX = 0.2;
  const clearCorner = () => {
    const br = btn.getBoundingClientRect(); if (!br.width) return;
    const area = innerWidth * innerHeight;
    btn.style.visibility = 'hidden';
    const seen = new Map();
    try {
      for (let x = br.left + 2; x <= br.right + 2; x += 9) for (let y = br.top + 2; y <= br.bottom + 2; y += 9) {
        for (const e of document.elementsFromPoint(x, y)) {
          if (e.tagName === 'CANVAS' || e === document.body || e === document.documentElement) break;
          const root = e.closest(ROOTS);
          if (!root || e.closest(NOT) || e.closest('.fe-tl,.fe-tr,.fe-bl,.gs,[data-gn-ok]')) break;
          const er = e.getBoundingClientRect(); if (er.width * er.height > area * ROW_MAX) continue;
          const cs = getComputedStyle(e);
          const inky = (!e.children.length && (e.textContent || '').trim()) || /^(BUTTON|INPUT|SELECT|IMG|svg|A|H1|H2|H3)$/.test(e.tagName) || cs.backgroundImage !== 'none';
          if (!inky) continue;
          // where the ink really is (centred text in a wide heading box may not reach the corner)
          let ink = er;
          if (!e.children.length && (e.textContent || '').trim()) { const rg = document.createRange(); rg.selectNodeContents(e); ink = rg.getBoundingClientRect(); }
          if (ink.left > br.right + 4 || ink.right < br.left - 4 || ink.top > br.bottom + 4 || ink.bottom < br.top - 4) break;
          // the biggest box around it that still starts in the corner: the header row, not one letter
          let row = e;
          for (let a = e.parentElement; a && a !== root && root.contains(a); a = a.parentElement) {
            const ar = a.getBoundingClientRect();
            if (ar.width * ar.height > area * ROW_MAX || ar.left > br.right || ar.top > br.bottom) break;
            row = a;
          }
          if (!seen.has(row)) seen.set(row, ink);
          break;
        }
      }
    } finally { btn.style.visibility = ''; }
    // the main Start button must never be pushed off the bottom by a nudge
    const GO = '[data-a="start"],[data-a="go"],[data-a="ladgo"],[data-go="start"],[data-act="go"],[data-act="start"],#lb-start,#b-go,#go,#hgo,#ready';
    const goBottoms = () => [...document.querySelectorAll(GO)].filter(vis).map((g) => g.getBoundingClientRect().bottom);
    for (const [row, ink] of seen) {
      if (row.dataset.gnNudge) continue;
      const r = row.getBoundingClientRect(), cs = getComputedStyle(row);
      const centred = cs.textAlign === 'center' || cs.justifyContent === 'center';
      const dx = Math.ceil((br.right + 8 - ink.left) * (centred ? 2 : 1)), dy = Math.ceil(br.bottom + 6 - ink.top);
      row.dataset.gnNudge = '1';
      if (r.width - dx > Math.max(140, r.width * 0.5)) {
        row.style.paddingLeft = `${parseFloat(cs.paddingLeft) + dx}px`;
        // made the heading wrap onto a second line: move it down instead
        if (row.getBoundingClientRect().height > r.height + 4) row.style.paddingLeft = '';
        else continue;
      }
      const before = goBottoms();
      row.style.paddingTop = `${parseFloat(cs.paddingTop) + dy}px`;
      const after = goBottoms();
      if (after.some((b, i) => b > innerHeight + 1 && b > (before[i] ?? 0) + 1)) {
        // no room to move it down either: shrink the button to its icon over this screen instead
        row.style.paddingTop = '';
        row.dataset.gnNudge = 'mini';
      }
    }
    btn.classList.toggle('mini', [...document.querySelectorAll('[data-gn-nudge="mini"]')].some(vis));  };

  let played = false, askT = 0;
  // title logos never run off the right edge (long names on phones)
  const fitLogo = () => {
    const l = document.querySelector('.fe-title .fe-logo');
    if (!l || !window.BRAND || !l.offsetWidth) return;
    const r = l.getBoundingClientRect();
    if (r.right > innerWidth - 6 || (l.style.fontSize && l.dataset.gnW !== String(innerWidth))) { l.dataset.gnW = String(innerWidth); window.BRAND.fit(l); }
  };
  // title menu labels are never cut off: a side note that doesn't fit is dropped, then the label shrinks a little
  const fitItems = () => {
    const key = String(innerWidth) + 'x' + innerHeight;
    for (const it of document.querySelectorAll('.fe-title .fe-item')) {
      if (it.dataset.gnFit === key || !it.offsetWidth) continue;
      it.dataset.gnFit = key;
      const sm = it.querySelector('small');
      it.style.fontSize = ''; if (sm) sm.style.display = '';
      if (sm && (sm.scrollWidth > sm.clientWidth + 1 || it.scrollWidth > it.clientWidth + 1)) sm.style.display = 'none';
      // the label's ink against the button's slanted right edge
      const tight = () => {
        if (it.scrollWidth > it.clientWidth + 1) return true;
        const r = document.createRange(); r.selectNodeContents(it);
        if (sm && sm.style.display !== 'none') r.setEndBefore(sm);
        return r.getBoundingClientRect().right > it.getBoundingClientRect().right - 12;
      };
      if (tight()) {
        const base = parseFloat(getComputedStyle(it).fontSize);
        for (let f = 0.94; f >= 0.6 && tight(); f -= 0.06) it.style.fontSize = (base * f).toFixed(1) + 'px';
      }
    }
  };
  const update = () => {
    fitLogo(); fitItems();
    if (document.getElementById('fe-lock')) { btn.classList.add('off'); return; }
    const p = playing(), m = !p && menuUp();
    // a match has started once no menu is up; back on the title screen it's over
    if (onTitle()) played = false; else if (!m) played = true;
    btn.classList.toggle('off', !m);
    if (m) clearCorner();
    btn.tabIndex = m ? 0 : -1;
    if (!m && askT) disarm();
  };
  const disarm = () => { clearTimeout(askT); askT = 0; btn.classList.remove('ask'); label('Home'); };
  const go = () => {
    try { sessionStorage.setItem('gn.from', id); } catch (e) { /* ignore */ }
    location.href = hub;
  };
  const stop = (e) => e.stopPropagation();
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup']) btn.addEventListener(ev, stop, { passive: true });
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (btn.classList.contains('off')) return;
    if (!played || askT) { go(); return; }
    btn.classList.add('ask'); label('Leave?');
    askT = setTimeout(disarm, 3000);
  });
  btn.addEventListener('keydown', (e) => e.stopPropagation());

  const start = () => {
    document.body.appendChild(btn);
    update();
    let q = false;
    const later = () => { if (!q) { q = true; setTimeout(() => { q = false; update(); }, 150); } };
    new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    document.addEventListener('pointerlockchange', later);
    addEventListener('resize', later);
    setInterval(update, 500);
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  // ---- play time. Seconds this game is open and in use are added to the signed-in name
  // (shared/profile.js), or kept as '~guest' until someone signs in (shared/stats.js hands them
  // over). Counted only while the page is showing and something was pressed, moved or tapped in
  // the last 5 minutes, so a tab left open does not log hours. One small write every 15 seconds.
  const T_KEY = 'gn.time.v1', P_KEY = 'bbp.profile.v1', TICK = 15, IDLE = 300000;
  let lastInput = Date.now(), lastTick = Date.now(), padStamp = 0;
  const poke = () => { lastInput = Date.now(); };
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel']) addEventListener(ev, poke, { passive: true, capture: true });
  const padUsed = () => {
    let t = 0;
    try { for (const g of (navigator.getGamepads ? navigator.getGamepads() : [])) if (g) t += g.timestamp || 0; } catch (e) { /* no pads */ }
    if (t !== padStamp) { padStamp = t; return true; }
    return false;
  };
  const who = () => {
    try { const n = String((JSON.parse(localStorage.getItem(P_KEY)) || {}).name || '').trim().slice(0, 14).trim().toLowerCase(); return n || '~guest'; } catch (e) { return '~guest'; }
  };
  const bank = () => {
    const now = Date.now(), dt = Math.min((now - lastTick) / 1000, TICK * 2); // a sleeping laptop is not play time
    lastTick = now;
    if (padUsed()) poke();
    if (!id || dt <= 0 || document.visibilityState !== 'visible' || now - lastInput > IDLE) return;
    try {
      const t = JSON.parse(localStorage.getItem(T_KEY)) || {}, k = who(), mine = t[k] || (t[k] = {});
      mine[id] = Math.round(((+mine[id] || 0) + dt) * 10) / 10;
      localStorage.setItem(T_KEY, JSON.stringify(t));
    } catch (e) { /* private mode or full */ }
  };
  setInterval(bank, TICK * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') bank(); else lastTick = Date.now(); });
  addEventListener('pagehide', bank);
  window.GNHome = { go, update };
})();
