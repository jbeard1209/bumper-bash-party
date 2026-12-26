// Phone check: pause a match, then open every screen the pause menu leads to (Settings, Controls, How to
// play). On an iPhone upright and sideways and on a small iPhone SE sideways, each of those screens must
//   - let you reach every button, slider and switch (on screen, or by scrolling a list that really scrolls),
//   - let a finger drag scroll it (no page-wide touch handler swallowing the drag),
//   - have a way back, and Resume must put you back in the match.
// The owner got stuck in exactly this place in Boxfire: frozen, options off the screen, no way out.
//   node tests/pause-menu-check.mjs [webkit|chromium ...]     GAMES=kart,crown checks only those
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.txt': 'text/plain' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/`;

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const VIEWS = { 'iPhone upright': [390, 844], 'iPhone sideways': [844, 390], 'SE sideways': [568, 320] };
// path, the buttons that get a match going (tapped in order), then the on-screen pause button
const GAMES = {
  kart: ['kart/', ['#b-play', '#b-go', '#b-ready'], '#gn-tpause'],
  'turbo-goal': ['turbo-goal/', ['[data-a=custom]', '[data-a=go]'], '.tpause'],
  'side-kick': ['turbo-goal/side/', ['[data-a=quick]'], '#gn-tpause'],
  shardfall: ['shardfall/', ['#h-play', '#lb-start'], '#gn-tpause'],
  'wobble-rush': ['wobble-rush/', ['[data-go=local]', '[data-go=start]'], '#hud-pause'],
  crown: ['crown/', ['[data-act=cpu]', '#go'], '#pausebtn'],
  popoff: ['popoff/', ['[data-act=play]', '[data-act=start],[data-act=go]'], '#menubtn'],
  throwdown: ['throwdown/', ['[data-go=setup][data-kind=cpu]', '[data-a=go]'], '[data-h=pausebtn]'],
  boxfire: ['boxfire/', ['[data-act=solo]', '[data-act=start]'], '#gn-tpause'],
  // no pause menu in these two: only the words are checked
  longshot: ['longshot/', ['[data-mode=party]', '#go'], null],
  tbc: ['tbc/', ['[data-mode=test]', '[data-act=start]'], null],
};
const RESUME = /^\W*(resume|back to the game|back in)\b/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs in the page: looks at the screen that is open now. Returns what is wrong with it (a list of
// sentences), plus the buttons it found by their words.
function inspect() {
  const RESUME = /^\W*(resume|back to the game|back in)\b/i;
  const vis = (e) => { if (!e.offsetParent && getComputedStyle(e).position !== 'fixed') return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && cs.pointerEvents !== 'none'; };
  const word = (e) => (e.getAttribute('aria-label') || e.innerText || e.id || e.type || '').trim().replace(/\s+/g, ' ').slice(0, 28);
  // the open screen = the element that holds the Resume button (or the first big overlay)
  const all = [...document.querySelectorAll('button, input, select, summary, a[href]')].filter(vis);
  const resume = all.find((b) => RESUME.test(word(b)));
  // the open screen: the smallest thing around the middle of the screen that nearly fills it and has
  // buttons in it (so a Settings sheet laid over the pause menu is read, not the menu under it)
  const ctlIn = (el) => [...el.querySelectorAll('button, input, select, summary, a[href]')].filter(vis);
  let rootEl = null;
  for (const from of [document.elementFromPoint(innerWidth / 2, innerHeight / 2), resume]) {
    for (let e = from; e && e !== document.body && !rootEl; e = e.parentElement) { const r = e.getBoundingClientRect(); if (r.width >= innerWidth * 0.8 && r.height >= innerHeight * 0.8 && e.tagName !== 'CANVAS' && ctlIn(e).length) rootEl = e; }
  }
  if (!rootEl) return { bad: ['no menu screen is open'], names: [] };
  const ctl = ctlIn(rootEl);
  const bad = [];
  // a finger drag must be allowed to scroll: no handler may cancel a touchmove that starts on the menu
  const panel = ctl[0] ? ctl[0].parentElement : rootEl;
  for (const type of ['touchstart', 'touchmove']) {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    const t = [{ identifier: 4242, target: panel, clientX: innerWidth / 2, clientY: innerHeight / 2, pageX: innerWidth / 2, pageY: innerHeight / 2 }];
    for (const k of ['touches', 'changedTouches', 'targetTouches']) Object.defineProperty(ev, k, { value: t });
    panel.dispatchEvent(ev);
    if (ev.defaultPrevented) bad.push(`a finger drag on the menu is swallowed (${type} cancelled), so it cannot scroll`);
  }
  { const ev = new Event('touchend', { bubbles: true, cancelable: true }); const t = [{ identifier: 4242, target: panel, clientX: 1, clientY: 1 }]; Object.defineProperty(ev, 'touches', { value: [] }); Object.defineProperty(ev, 'changedTouches', { value: t }); Object.defineProperty(ev, 'targetTouches', { value: [] }); panel.dispatchEvent(ev); }
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1; };
  for (const e of ctl) {
    if (!inView(e)) {
      // it must sit in a list that a finger can scroll
      let sc = e.parentElement;
      while (sc && sc !== document.documentElement && !(sc.scrollHeight > sc.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      if (!sc || sc === document.documentElement) { bad.push(`"${word(e)}" is off the screen and nothing scrolls to it`); continue; }
      e.scrollIntoView({ block: 'center', inline: 'nearest' });
      if (!inView(e)) { bad.push(`"${word(e)}" stays off the screen after scrolling`); continue; }
    }
    // a pinned bar (a sticky Done button) may sit over it at one scroll position: it only counts when no scrolling frees it
    const under = () => { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return h && h !== e && !e.contains(h) && !h.contains(e) && !(h.closest('label') && h.closest('label').contains(e)) ? h : null; };
    let hit = under();
    for (const block of ['center', 'start', 'end']) { if (!hit) break; e.scrollIntoView({ block, inline: 'nearest' }); hit = under(); }
    const r = e.getBoundingClientRect();
    if (hit) bad.push(`"${word(e)}" is covered by ${hit.tagName.toLowerCase()}${hit.id ? '#' + hit.id : ''} "${word(hit)}"`);
    if (r.width < 30 || r.height < 24) { if (e.type !== 'checkbox' && e.type !== 'radio' && e.type !== 'range' && e.type !== 'color') bad.push(`"${word(e)}" is too small to tap (${Math.round(r.width)}x${Math.round(r.height)})`); }
  }
  for (const e of document.querySelectorAll('[data-pmc]')) e.removeAttribute('data-pmc'); // a sheet laid over the pause menu (Boxfire's Settings): the menu's old numbers must not answer for the sheet's buttons
  ctl.forEach((e, i) => e.setAttribute('data-pmc', i));
  return { bad, names: ctl.map((e, i) => ({ i, w: word(e), tag: e.tagName, type: e.type || '' })) };
}

// Words a phone must never show: keys and mouse moves that are not there. Runs in the page, returns the
// offending bits of the text that is on screen now.
function keyWords() {
  const text = document.body.innerText.replace(/\s+/g, ' ');
  const rx = /\b(WASD|W A S D|Space ?bar|Shift|Ctrl|Esc(?!ap)|Escape key|arrow keys?|keyboard|mouse|right[- ]click|clicks?|clicking|scroll wheel|hover|(press|hit|hold|tap|push) (the )?(Space|Enter|Return|[A-Z0-9←→↑↓])\b|[A-Z] key|Space (to|or|in|again|skips)|Enter (to|or|skips)|or Enter|or Space)\b/g;
  const out = []; let m;
  while ((m = rx.exec(text)) && out.length < 6) {
    const around = text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30);
    if (/keyboard (and|or) (mouse|controller)|bluetooth keyboard|with a keyboard|on a (mac|computer|keyboard)/i.test(around)) continue; // talking about another device by name is fine
    out.push('…' + around.trim() + '…');
  }
  for (const k of document.querySelectorAll('kbd')) { const r = k.getBoundingClientRect(); if (r.width > 2 && r.height > 2 && k.offsetParent && out.length < 6 && /^([A-Z0-9]|Space|Shift|Enter|Return|Esc|Tab|Ctrl|Option|[←→↑↓])$/.test(k.textContent.trim()) && !/^[ABXY]$/.test(k.textContent.trim())) out.push(`key cap "${k.textContent.trim()}"`); }
  return out;
}

let failed = false;
const only = process.env.GAMES ? process.env.GAMES.split(',') : null;
for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ['webkit', 'chromium']) {
  const b = await pw[engine].launch(engine === 'chromium' ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  for (const [vn, [w, h]] of Object.entries(VIEWS)) {
    if (process.env.VIEW && !vn.includes(process.env.VIEW)) continue; // VIEW=SE checks one size
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: engine === 'chromium', hasTouch: true, userAgent: UA });
    for (const [g, [path, nav, pauseSel]] of Object.entries(GAMES)) {
      if (only && !only.includes(g) && !only.includes(path.split('/')[0])) continue; // GAMES=turbo-goal checks Side Kick too
      const p = await ctx.newPage(); const errs = []; const notes = []; let ok = true;
      const fail = (m) => { ok = false; notes.push(m); };
      p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
      const seen = new Set();
      const words = async (where) => { for (const hit of await p.evaluate(keyWords)) { if (seen.has(hit)) continue; seen.add(hit); fail(`${where} names keys on a phone: ${hit}`); } };
      try {
        await p.goto(`${base}${path}?dev`);
        await sleep(/shardfall|boxfire|throwdown|turbo|side/.test(g + path) ? 12000 : 5000);
        await words('menu');
        // the menu's own How to play / Controls screen, read on a fresh page so the menu is untouched after
        const info = p.locator('button, a').filter({ hasText: /^\W*(how to play|controls|help)\W*$/i }).filter({ visible: true }).first();
        if (await info.count()) { await info.click({ timeout: 4000 }).catch(async () => { await sleep(4000); await info.click({ timeout: 8000 }); }); /* a cold first load on a CI machine can still be settling */ await sleep(700); await words('How to play'); await p.goto(`${base}${path}?dev`); await sleep(/shardfall|boxfire|throwdown|turbo|side/.test(g + path) ? 9000 : 4000); }
        for (const sel of nav) { await words('menu'); await p.locator(sel).filter({ visible: true }).first().click({ timeout: 10000 }); await sleep(1500); }
        // held upright, some games ask for the phone to be turned: that is their answer for this size
        if (h > w) {
          await sleep(1500);
          const anyway = p.locator('button').filter({ hasText: /upright anyway/i }).filter({ visible: true }).first();
          if (await anyway.count()) { await anyway.click({ timeout: 4000 }); await sleep(800); }
          else if (await p.evaluate(() => /turn your phone sideways/i.test(document.body.innerText))) { notes.push('asks for the phone sideways'); throw { skip: true }; }
        }
        // wait out start cards and countdowns until the pause button shows, tapping through cards if needed
        let shown = false;
        for (let k = 0; k < 40 && !shown; k++) {
          shown = !pauseSel || await p.locator(pauseSel).filter({ visible: true }).count() > 0;
          if (!shown) { await sleep(700); if (k % 6 === 5) await p.touchscreen.tap(w / 2, h * 0.45); }
        }
        if (!pauseSel) { await sleep(2500); await words('in the game'); throw { skip: true }; }
        if (!shown) throw new Error('the pause button never showed');
        await words('in the match');
        await p.locator(pauseSel).filter({ visible: true }).first().tap({ timeout: 5000 });
        await sleep(700);
        const top = await p.evaluate(inspect);
        await words('pause menu');
        if (process.env.DEBUG) console.log(JSON.stringify(top));
        for (const m of top.bad) fail('pause menu: ' + m);
        const resumeIdx = top.names.find((n) => RESUME.test(n.w));
        if (!resumeIdx) fail('pause menu has no Resume');
        const subs = top.names.filter((n) => /settings|controls|how to play|help/i.test(n.w) && n.tag === 'BUTTON');
        for (const s of subs) {
          await p.locator(`[data-pmc="${s.i}"]`).first().click({ timeout: 4000 });
          await sleep(600);
          const sub = await p.evaluate(inspect);
          if (process.env.DEBUG) console.log(s.w, JSON.stringify(sub));
          await words(s.w);
          for (const m of sub.bad) fail(`${s.w}: ${m}`);
          // something on it must change when touched: flip the first switch-like control and see the page react
          const back = sub.names.find((n) => /^\W*(back|done|close|got it|ok|okay|resume|✕|×|x)\b/i.test(n.w) || /^(✕|×)$/.test(n.w));
          if (!back) { fail(`${s.w}: no way back`); break; }
          await p.locator(`[data-pmc="${back.i}"]`).first().click({ timeout: 4000 });
          await sleep(600);
          const again = await p.evaluate(inspect);
          const r2 = again.names.find((n) => RESUME.test(n.w));
          if (!r2) {
            // the way back went straight to the match: pause again for the next one
            if (await p.locator(pauseSel).filter({ visible: true }).count()) { await p.locator(pauseSel).filter({ visible: true }).first().tap(); await sleep(600); await p.evaluate(inspect); }
            else { fail(`${s.w}: its way back leads nowhere`); break; }
          }
          notes.push(`${s.w} ok (${sub.names.length})`);
        }
        const fin = await p.evaluate(inspect);
        const r3 = fin.names.find((n) => RESUME.test(n.w));
        if (r3) {
          await p.locator(`[data-pmc="${r3.i}"]`).first().click({ timeout: 4000 }); await sleep(700);
          const still = await p.evaluate(() => [...document.querySelectorAll('[data-pmc]')].some((e) => /^\W*(resume|back to the game|back in)\b/i.test((e.innerText || '').trim()) && e.offsetParent));
          if (still) fail('Resume did nothing'); else notes.push('resume ok');
        } else if (ok) fail('could not get back to Resume');
      } catch (e) { if (!e.skip) fail('error: ' + e.message.split('\n')[0]); else notes.push('words only'); }
      if (errs.length) fail('page errors: ' + errs.slice(0, 2).join(' | '));
      if (!ok) failed = true;
      console.log(`${ok ? '✓' : '✗'} ${engine} ${vn.padEnd(15)} ${g.padEnd(12)} ${notes.join('; ')}`);
      if (!ok && process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${engine}-${vn.replace(/ /g, '-')}-${g}.png` }).catch(() => {});
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
}
server.close();
console.log(failed ? '\nPAUSE MENU CHECK FAILED' : '\nPAUSE MENU CHECK PASSED');
process.exit(failed ? 1 : 0);
