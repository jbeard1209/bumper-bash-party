// Shared boot / loading screen. Classic script, include right after <body> on a game page:
//   <script src="../shared/brand.js"></script><script src="../shared/boot.js"></script>
// It covers the page at once with the game's key art, logo, a rotating tip and a
// progress bar that follows the files the page is really downloading, then wipes
// away when the game's own title screen is ready.
//
// The hub uses FEBoot.show(id, { enter: true }) to play the same screen as a
// transition before it navigates, so going hub -> game reads as one loading screen.
(function () {
  const B = window.BRAND; if (!B) return;
  const root = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : '../shared/';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function build(id, opts) {
    const g = B.games[id];
    const el = document.createElement('div');
    el.id = 'fe-boot';
    el.setAttribute('role', 'status'); el.setAttribute('aria-label', `Loading ${g.title}`);
    el.style.cssText = `position:fixed;inset:0;z-index:2147483000;background:#0b0820;--acc:${g.accent}`;
    if (opts.enter) el.className = 'enter';
    // a tip that names keys comes as [with keys, for touch]: a phone never reads about keys it does not have
    const touchOnly = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
    const tips = g.tips.map((t) => (Array.isArray(t) ? t[touchOnly ? 1 : 0] : t)).sort(() => Math.random() - 0.5);
    el.innerHTML = `
      <div class="fe-art" style="background-image:url('${root}art/${id}.webp')"></div>
      <div class="fe-shade"></div><div class="fe-stripes"></div><div class="fe-slab"></div>
      <div class="fe-lockup">
        <div class="fe-kicker">${esc(g.kicker)}</div>
        ${B.logo(id)}
        <div class="fe-tagline">${esc(g.tagline)}</div>
      </div>
      <div class="fe-foot">
        <div class="fe-tip"><b><i>TIP</i></b><span class="in">${esc(tips[0])}</span></div>
        <div class="fe-load">
          <div class="fe-row"><span class="fe-lbl"><i class="fe-gem"></i>Loading</span><span class="fe-pct">0<small>%</small></span></div>
          <div class="fe-track"><div class="fe-fill"></div></div>
          <div class="fe-status">Getting things ready…</div>
        </div>
      </div>`;
    let ti = 0;
    const tipT = setInterval(() => {
      ti = (ti + 1) % tips.length;
      const s = el.querySelector('.fe-tip span'); if (!s) return;
      s.classList.remove('in'); void s.offsetWidth; s.textContent = tips[ti]; s.classList.add('in');
    }, 3600);
    const refit = () => B.fit(el.querySelector('.fe-logo'));
    addEventListener('resize', refit);
    if (document.fonts) document.fonts.load('40px "Lilita One"').then(() => requestAnimationFrame(refit)).catch(() => {});
    el._refit = refit;
    el._stop = () => { clearInterval(tipT); removeEventListener('resize', refit); };
    return el;
  }

  function setProgress(el, f, status) {
    const p = Math.max(0, Math.min(1, f));
    el.querySelector('.fe-fill').style.transform = `scaleX(${p.toFixed(3)})`;
    el.querySelector('.fe-pct').innerHTML = `${Math.round(p * 100)}<small>%</small>`;
    if (status) el.querySelector('.fe-status').textContent = status;
  }

  // ---------------------------------------------------------------- game page: auto boot
  function bootGame(id) {
    const el = build(id, {});
    document.body.insertBefore(el, document.body.firstChild);
    el._refit();
    const t0 = performance.now();
    let files = 0, bytes = 0, shown = 0, done = false;
    // came from the hub's launch transition: carry its bar on instead of restarting at 0
    try { if (sessionStorage.getItem('fe.launch') === id) { shown = 0.2; sessionStorage.removeItem('fe.launch'); } } catch { /* storage off */ }
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) { files++; bytes += e.transferSize || e.encodedBodySize || 0; }
      }).observe({ type: 'resource', buffered: true });
    } catch { /* old browser: time-based bar only */ }

    const ownLoaderGone = () => {
      const l = document.getElementById('loading');
      if (!l) return true;
      const cs = getComputedStyle(l);
      return l.classList.contains('done') || l.classList.contains('hidden') || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05;
    };
    const ready = () => {
      const canvas = document.querySelector('#game canvas, body > canvas');
      const screen = document.getElementById('screen');
      return !!canvas && (!screen || screen.children.length > 0 || (screen.textContent || '').trim().length > 0) && ownLoaderGone();
    };
    let fontsOk = false;
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => { fontsOk = true; });

    let readyAt = 0, last = performance.now();
    // a timer, not requestAnimationFrame: a busy first frame (shader compiles) can stall rAF for seconds
    const tick = () => {
      if (done) return;
      const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000); last = now;
      const t = (performance.now() - t0) / 1000;
      const isReady = ready() && fontsOk;
      if (isReady && !readyAt) readyAt = performance.now();
      // files seen and time both push the bar, never past 94% until the game says it's ready
      const target = isReady ? 1 : Math.min(0.94, Math.max(1 - Math.exp(-files / 14), 0.9 * (1 - Math.exp(-t / 2.6))));
      shown += (target - shown) * (1 - Math.exp(-dt * (isReady ? 9 : 3)));
      const mb = bytes / 1048576;
      setProgress(el, shown, isReady ? 'Ready!' : files ? `Loading ${files} files${mb >= 0.1 ? ` · ${mb.toFixed(1)} MB` : ''}` : 'Getting things ready…');
      const minShow = 900;
      if ((isReady && shown > 0.97 && now - t0 > minShow && now - readyAt > 250) || t > 25) { finish(); return; }
      setTimeout(tick, 40);
    };
    const finish = () => {
      done = true; setProgress(el, 1, 'Ready!');
      el.classList.add('out'); el._stop();
      setTimeout(() => el.remove(), 700);
    };
    setTimeout(tick, 40);
  }

  // ---------------------------------------------------------------- hub: launch transition
  function show(id, opts = {}) {
    const old = document.getElementById('fe-boot'); if (old) old.remove();
    const el = build(id, { enter: opts.enter !== false });
    document.body.appendChild(el);
    el._refit();
    let p = 0;
    const t = setInterval(() => { p += (0.22 - p) * 0.2; setProgress(el, p, 'Getting things ready…'); }, 50);
    el._stop = ((s) => () => { s(); clearInterval(t); })(el._stop);
    return el;
  }

  window.FEBoot = { show, build };
  const id = B.current();
  if (id && !window.FE_NO_BOOT) bootGame(id);
  // the same Home button on every game page (shared/gamenav.js)
  if (id && !window.GN_NO_HOME) { const s = document.createElement('script'); s.src = root + 'gamenav.js'; document.head.appendChild(s); }
})();
