// plays the whole tutorial with real touch events on a phone-sized screen (needs a server on localhost:8123)
import { chromium } from 'playwright';
const [,, w = '844', h = '390', shots = ''] = process.argv;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const p = await ctx.newPage(); let bad = 0;
p.on('pageerror', e => { console.log('ERR', e.message); bad++; });
await p.goto('http://localhost:8123/crown/?dev');
await p.waitForFunction(() => window.CS, null, { timeout: 30000 });
await p.waitForTimeout(1000);
await p.evaluate(() => { localStorage.setItem('cs_seen', '3'); CS.startTutorial(); });
await p.waitForTimeout(3800);
const cdp = await ctx.newCDPSession(p);
const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const tap = async (x, y) => { await tp('touchStart', x, y); await p.waitForTimeout(60); await tp('touchEnd'); await p.waitForTimeout(200); };
const at = (x, y) => p.evaluate(([x, y, W, H]) => { let sx = 0, sy = 0, n = 0; for (let py = 40; py < H; py += 3) for (let px = 0; px < W; px += 3) { const el = document.elementFromPoint(px, py); if (el && el.closest('#tut, #hands, #top, button')) continue; const t = CS.view.tileAt(px, py); if (t && t.x === x && t.y === y) { sx += px; sy += py; n++; } } return n ? [sx / n, sy / n] : null; }, [x, y, +w, +h]);
const card = async (id) => { const el = await p.$(`#hands .card.slot[data-id="${id}"]`); if (!el) return null; const bb = await el.boundingBox(); if (!bb) return null; return [bb.x + bb.width / 2, bb.y + bb.height / 2]; };
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name} ${extra}`); if (!ok) bad++; };
const lesson = () => p.evaluate(() => (CS.S.tut ? CS.S.tut.i : -1));
// my drop squares, nearest to a point first; optionally away from home
const drops = (tx, ty, away) => p.evaluate(([tx, ty, away]) => { const m = CS.S.m, out = []; for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(0, x, y) && (!away || !m.b.home[0][m.idx(x, y)])) out.push([x, y]); return out.sort((a, b) => Math.hypot(a[0] - tx, a[1] - ty) - Math.hypot(b[0] - tx, b[1] - ty)); }, [tx, ty, away]);
const place = async (id, tx, ty, away) => { const ds = await drops(tx, ty, away); for (const d of ds.slice(0, 6)) { const pt = await at(...d); if (!pt) continue; const c = await card(id); if (!c) return null; await tap(...c); await tap(...pt); return d; } return null; };
const waitNext = async (i, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await lesson()) !== i) return true; await p.waitForTimeout(150); } return false; };
const foe = () => p.evaluate(() => { const m = CS.S.m; const u = m.units.find((q) => q.side === 1 && q.hp > 0); return u ? [u.x, u.y] : null; });
const shot = async (n) => { if (shots) await p.screenshot({ path: `${shots}/tut${n}-${w}.png` }); };
const panel = async () => { const r = await p.evaluate(() => { const t = document.querySelector('#tut').getBoundingClientRect(), hd = document.querySelector('#hands .hand').getBoundingClientRect(); return { t: [t.left, t.top, t.right, t.bottom].map(Math.round), overHand: !(t.bottom <= hd.top || t.top >= hd.bottom || t.right <= hd.left || t.left >= hd.right), off: t.left < 0 || t.top < 0 || t.right > innerWidth || t.bottom > innerHeight }; }); return r; };
console.log(`${w}x${h}`);
const k0 = await p.evaluate(() => CS.S.m.b.thrones[0]), k1 = await p.evaluate(() => CS.S.m.b.thrones[1]);
const titles = [];
for (let i = 0; i < 8; i++) {
  check(`lesson ${i + 1} is showing`, (await lesson()) === i); await p.waitForTimeout(250);
  titles.push(await p.evaluate(() => document.querySelector('#tut h3').textContent));
  const pn = await panel(); check(`  its card is on screen and off the hand`, !pn.overHand && !pn.off, JSON.stringify(pn.t)); await shot(i + 1);
  const lit = await p.evaluate(() => [...document.querySelectorAll('#hands .card.slot')].filter((c) => getComputedStyle(c).opacity > 0.9).map((c) => c.dataset.id));
  let ok = false;
  if (i === 0) { await place('pike', k0.x + 1, k0.y); ok = await waitNext(i, 6000); }
  if (i === 1) { await place('scout', k0.x + 1, k0.y); ok = await waitNext(i, 20000); }
  // a free square out on your colour: the three Pikemen of lesson 1 are walking up the lane, so look for one no
  // piece is on or next to, and try again if a piece steps onto it first ("That square is taken")
  if (i === 2) { for (let n = 0; n < 6 && !ok; n++) { const fr = await p.evaluate((k) => { const m = CS.S.m; let best = null, bd = 1e9; for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) { if (!m.canDropAt(0, x, y) || m.b.home[0][m.idx(x, y)] || m.occ[m.idx(x, y)] !== 0) continue; if (m.units.some((u) => u.hp > 0 && Math.max(Math.abs(u.x - x), Math.abs(u.y - y)) <= 1)) continue; const d = Math.hypot(x - k.x - 4, y - k.y); if (d < bd) { bd = d; best = [x, y]; } } return best || [k.x + 5, k.y]; }, k0); await place('archer', fr[0], fr[1], true); ok = await waitNext(i, 2500); } }
  if (i === 3 || i === 4) { for (let n = 0; n < 12 && !ok; n++) { const f = await foe(); if (f) await place('pike', f[0] - 1, f[1]); ok = await waitNext(i, 3000); } }
  if (i === 5) { const pt = await at(12, 5); await tap(...(await card('keg'))); await tap(...pt); ok = await waitNext(i, 8000); }
  if (i === 6) { for (let n = 0; n < 8 && !ok; n++) { const f = await foe(); if (f) await place('pike', f[0], f[1]); ok = await waitNext(i, 4000); } }
  if (i === 7) { for (let n = 0; n < 10 && !ok; n++) { await place('hopper', k1.x - 2, k1.y); for (let q = 0; q < 6 && !ok; q++) { await p.waitForTimeout(500); ok = await p.evaluate(() => CS.S.over); } } }
  check(`  done by playing it (${titles[i]}; lit cards: ${lit.join(',')})`, ok);
  if (!ok) { await shot(`${i + 1}-stuck`); break; }
}
await p.waitForTimeout(2500); await shot('end');
const end = await p.evaluate(() => ({ over: CS.S.over, w: CS.S.m.winner, text: (document.querySelector('.panel') || {}).innerText || '' }));
check('the tutorial ends with you taking the Rival king', end.over && end.w === 0 && /Tutorial complete/.test(end.text), end.text.replace(/\n+/g, ' | ').slice(0, 160));
console.log(bad ? `TUTORIAL TEST FAILED (${bad})` : 'TUTORIAL TEST PASSED'); await b.close(); process.exit(bad ? 1 : 0);
