// Needs the repo served at http://localhost:8123 (python3 -m http.server 8123) and Playwright.
// tests the three placing schemes with real touch events on a phone-sized screen
import { chromium } from 'playwright';
const [,, w = '844', h = '390'] = process.argv;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const p = await ctx.newPage(); let bad = 0;
p.on('pageerror', e => { console.log('ERR', e.message); bad++; });
await p.goto('http://localhost:8123/crown/?dev');
await p.waitForFunction(() => window.CS, null, { timeout: 30000 });
await p.waitForTimeout(1200);
await p.evaluate(() => { localStorage.setItem('cs_seen', '3'); CS.S.level = 'easy'; CS.startLocal({ seed: 5 }); CS.S.cpus.length = 0; });
await p.waitForTimeout(3500);
await p.evaluate(() => CS.setSpeed(0));
const cdp = await ctx.newCDPSession(p);
const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const tap = async (x, y) => { await tp('touchStart', x, y); await p.waitForTimeout(60); await tp('touchEnd'); await p.waitForTimeout(160); };
const refill = () => p.evaluate(() => { const q = CS.S.m.p[0]; q.en = 10; q.last = ''; });
// screen point of the middle of a tile (searched, so it follows the real camera)
const at = (x, y) => p.evaluate(([x, y, W, H]) => { let sx = 0, sy = 0, n = 0; for (let py = 60; py < H; py += 4) for (let px = 0; px < W; px += 4) { const t = CS.view.tileAt(px, py); if (t && t.x === x && t.y === y) { sx += px; sy += py; n++; } } return n ? [sx / n, sy / n] : null; }, [x, y, +w, +h]);
const home = await p.evaluate(() => { const m = CS.S.m; const out = []; for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(0, x, y)) out.push([x, y]); const t = m.b.thrones[0]; return { sq: out.filter(([x, y]) => Math.abs(y - t.y) <= 1 && x > t.x).slice(0, 12), t, k: m.b.thrones[1] }; });
const card = async (id) => { const bb = await (await p.$(`#hands .card.slot[data-id="${id}"]`)).boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2]; };
const last = () => p.evaluate(() => { const u = CS.S.m.units.filter((q) => q.side === 0); const q = u[u.length - 1]; return q ? { n: u.length, card: q.card, x: q.x, y: q.y, f: q.aimF } : { n: 0 }; });
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name} ${extra}`); if (!ok) bad++; };
let k = 0; const sq = () => home.sq[k++];
const clear = () => p.evaluate(() => { const m = CS.S.m; m.units.length = 0; m.occ.fill(0); });
console.log(`${w}x${h}`);

// ---- A: auto-aim
await p.evaluate(() => { CS.S.place = 'auto'; }); await refill();
let s = sq(), pt = await at(...s), c = await card('pike');
await tap(...c); await tap(...pt); let u = await last();
check('A tap card, tap square: placed, facing their king', u.n === 1 && u.x === s[0] && u.y === s[1] && u.f === 0, JSON.stringify(u));
await refill(); s = sq(); pt = await at(...s); c = await card('archer');
await tap(...c); await tp('touchStart', ...pt); await p.waitForTimeout(60); const up = await at(s[0], s[1] - 2); for (let i = 1; i <= 6; i++) { await tp('touchMove', pt[0] + (up[0] - pt[0]) * i / 6, pt[1] + (up[1] - pt[1]) * i / 6); await p.waitForTimeout(25); } await tp('touchEnd'); await p.waitForTimeout(200); u = await last();
check('A press and swipe up: placed facing up', u.card === 'archer' && u.x === s[0] && u.y === s[1] && u.f === 6, JSON.stringify(u));
// an enemy piece 2 squares behind the square: auto-aim turns to it
await refill(); s = sq(); await p.evaluate(([x, y]) => { CS.S.m.spawn(1, 'wall', x - 2, y, 0); }, [s[0] + 0, s[1]]).catch(() => {});
pt = await at(...s); c = await card('hopper'); await tap(...c); await tap(...pt); u = await last();
const occ = await p.evaluate(([x, y]) => { const m = CS.S.m; return m.units.some((q) => q.side === 1 && q.x === x - 2 && q.y === y); }, s);
check('A enemy close behind: auto-aim faces it', !occ || (u.card === 'hopper' && u.f === 4), JSON.stringify(u) + ' enemyThere ' + occ);

// ---- C: four arrows
await clear(); k = 0; await p.evaluate(() => { CS.S.place = 'arrows'; }); await refill();
s = sq(); pt = await at(...s); c = await card('lancer'); await tap(...c); await tap(...pt);
let pk = await p.evaluate(() => { const l = CS.S.locals[0]; return l.pick ? { four: l.pick.four, f: l.f } : null; });
check('C tap card, tap square: 4 arrows appear, toward-king chosen', pk && pk.four && pk.f === 0, JSON.stringify(pk));
await p.screenshot({ path: `/home/claude/shots/placeC-${w}.png` });
const dn = await at(s[0], s[1] + 1); await tap(...dn); u = await last();
check('C tap the down arrow: placed facing down', u.card === 'lancer' && u.x === s[0] && u.y === s[1] && u.f === 2, JSON.stringify(u));
await refill(); s = sq(); pt = await at(...s); c = await card('assassin'); await tap(...c); await tap(...pt); const far = await at(home.k.x - 3, home.k.y); await tap(...far); u = await last();
check('C tap anywhere else: accepts toward-king', u.card === 'assassin' && u.x === s[0] && u.y === s[1] && u.f === 0, JSON.stringify(u));

// ---- B: one drag
await clear(); k = 0; await p.evaluate(() => { CS.S.place = 'drag'; }); await refill();
s = sq(); pt = await at(...s); c = await card('ram');
await tp('touchStart', ...c); await p.waitForTimeout(80); for (let i = 1; i <= 10; i++) { await tp('touchMove', c[0] + (pt[0] - c[0]) * i / 10, c[1] + (pt[1] - c[1]) * i / 10); await p.waitForTimeout(25); }
await p.waitForTimeout(500);
const lk = await p.evaluate(() => !!(CS.S.drag && CS.S.drag.lock)); check('B hold on a square: it locks', lk);
await p.screenshot({ path: `/home/claude/shots/placeB-${w}.png` });
const lf = await at(s[0] - 2, s[1]); for (let i = 1; i <= 6; i++) { await tp('touchMove', pt[0] + (lf[0] - pt[0]) * i / 6, pt[1] + (lf[1] - pt[1]) * i / 6); await p.waitForTimeout(25); } await tp('touchEnd'); await p.waitForTimeout(250); u = await last();
check('B pull left and let go: placed on the locked square facing left', u.card === 'ram' && u.x === s[0] && u.y === s[1] && u.f === 4, JSON.stringify(u));
await refill(); s = sq(); pt = await at(...s); c = await card('champion');
await tp('touchStart', ...c); await p.waitForTimeout(60); for (let i = 1; i <= 8; i++) { await tp('touchMove', c[0] + (pt[0] - c[0]) * i / 8, c[1] + (pt[1] - c[1]) * i / 8); await p.waitForTimeout(15); } await tp('touchEnd'); await p.waitForTimeout(250); u = await last();
check('B quick drag and release: placed, auto-aimed', u.card === 'champion' && u.x === s[0] && u.y === s[1] && u.f === 0, JSON.stringify(u));
console.log(bad ? `PLACE TEST FAILED (${bad})` : 'PLACE TEST PASSED');
await b.close(); process.exit(bad ? 1 : 0);
