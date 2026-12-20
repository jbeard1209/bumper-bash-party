// Lock check: a game locked in games.json must stop being playable quickly on a device that is
// online, including a phone Home Screen app with the service worker and a stored copy.
//   node tests/lock-check.mjs [webkit|chromium ...]
// With the service worker running and games.json already stored (unlocked), the server then
// locks one game and the test checks:
//   1. the hub left open shows it as UPGRADING after coming back to the screen (no reload)
//   2. a game page left open shows the lock notice after coming back to the screen
//   3. opening the game fresh shows the lock (the stored, unlocked list is not used online)
//   4. a slow server (no answer for 20 s): the stored list keeps its last known locks
//   5. truly offline: the stored list drops locks, so downloaded games still play on a plane
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const PREFIX = '/bumper-bash-party';
const GAME = 'popoff'; // light page, quick to load in every engine
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.txt': 'text/plain' };
let lockOn = false, slowList = false;
const listText = async () => {
  const list = JSON.parse(await readFile(join(root, 'games.json'), 'utf8'));
  for (const g of list) { delete g.locked; if (lockOn && g.path.replace(/\/$/, '') === GAME) g.locked = true; }
  return JSON.stringify(list);
};
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith(PREFIX + '/')) throw new Error('outside');
    p = p.slice(PREFIX.length);
    if (p.endsWith('/')) p += 'index.html';
    if (p === '/games.json') {
      if (slowList) await new Promise((r) => setTimeout(r, 20000));
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=600' });
      return res.end(await listText());
    }
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=600' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}${PREFIX}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const back = (page) => page.evaluate(() => {
  for (const v of ['hidden', 'visible']) {
    Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    Object.defineProperty(document, 'hidden', { value: v === 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }
});
const hubShowsLock = (page) => page.evaluate(() => [...document.querySelectorAll('.card .nm')].some((n) => n.textContent.includes('🔒')));
const gameLocked = (page) => page.evaluate(() => !!document.getElementById('fe-lock'));
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };

let failed = false;
const check = (name, ok) => { console.log(`  ${ok ? '✓' : '✗'} ${name}`); if (!ok) failed = true; };
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['webkit', 'chromium']) {
  console.log(name);
  lockOn = false; slowList = false;
  const browser = await pw[name].launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const hub = await ctx.newPage();
  await hub.goto(base);
  await hub.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => {});
  if (!(await hub.evaluate(() => !!navigator.serviceWorker.controller))) { await hub.reload(); await sleep(1500); }
  check('service worker controls the hub', await hub.evaluate(() => !!navigator.serviceWorker.controller));
  const game = await ctx.newPage();
  await game.goto(base + GAME + '/');
  await sleep(2000);
  check('game opens while unlocked', !(await gameLocked(game)));

  lockOn = true;
  await back(hub);
  check('1. hub left open shows the lock after coming back', await waitFor(() => hubShowsLock(hub)));
  await back(game);
  check('2. game left open shows the lock after coming back', await waitFor(() => gameLocked(game)));
  const fresh = await ctx.newPage();
  await fresh.goto(base + GAME + '/');
  check('3. opening the game fresh shows the lock', await waitFor(() => gameLocked(fresh), 8000));
  await fresh.close();

  // Only the games list is slow here, and each slow answer holds one of the browser's few
  // connections to the server for 20 s. Close the pages left open above first: their own lock
  // re-checks would otherwise use those connections up and starve this page's files (WebKit
  // then took over 45 s to even reach lock.js, a false failure).
  await game.close(); await hub.close();
  slowList = true;
  const slow = await ctx.newPage();
  await slow.goto(base + GAME + '/', { timeout: 90000 }).catch(() => {});
  // the lock can arrive from the page's first check or from its follow-up check, which reloads
  // the page: wait for it, let any reload finish, and make sure it is still locked after
  let slowLocked = await waitFor(() => gameLocked(slow), 75000);
  await slow.waitForLoadState('load', { timeout: 60000 }).catch(() => {});
  await sleep(2500);
  slowLocked = slowLocked && await waitFor(() => gameLocked(slow), 60000);
  check('4. slow server: stored list keeps the lock', slowLocked);
  let swList = false;
  for (let i = 0; i < 3 && !swList; i++) {
    swList = await slow.evaluate(async (g) => { const r = await fetch('../games.json?t=' + Date.now()); const l = await r.json(); return !!l.find((x) => x.path.replace(/\/$/, '') === g).locked; }, GAME).catch(() => false);
    if (!swList) await sleep(3000);
  }
  check('4. slow server: the service worker answers with the lock kept', swList);
  await slow.close();
  slowList = false;

  // lifted lock: a page showing the notice opens the game by itself
  lockOn = false;
  const wait = await ctx.newPage();
  lockOn = true; await wait.goto(base + GAME + '/'); const wasLocked = await waitFor(() => gameLocked(wait), 8000);
  lockOn = false; await back(wait);
  check('6. lock lifted: the notice goes away by itself', wasLocked && await waitFor(async () => !(await gameLocked(wait)), 15000));
  await wait.close();
  lockOn = true;

  await ctx.setOffline(true);
  const off = await ctx.newPage();
  await off.goto(base + GAME + '/').catch(() => {});
  await sleep(3000);
  check('5. offline: downloaded game still opens', !(await gameLocked(off)) && (await off.evaluate(() => document.body.innerText.length > 20)));
  await ctx.close();
  await browser.close();
}
server.close();
console.log(failed ? 'LOCK CHECK FAILED' : 'LOCK CHECK PASSED');
process.exit(failed ? 1 : 0);
