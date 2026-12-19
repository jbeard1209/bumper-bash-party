// Offline check: does every game really work with no internet after "Download all games"?
//   node tests/offline-check.mjs [webkit|chromium ...]
// For each browser engine, with a real on-disk browser profile:
//   1. online: open the hub, tap ✈️ > Download all games, wait for "Ready"
//   2. quit the browser, start it again with the network cut (like opening the app on a plane)
//   3. load the hub and every game, start a bot / CPU match in each, type answers in the word
//      games; fail on any page error or any file of the site that could not be loaded
//   4. back online, change a file on the server, open the hub: the stored copy must pick up the
//      change by itself; then offline again, the new file must be the one served
// The site is served from a temporary copy at /bumper-bash-party/ (same path as GitHub Pages).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import pw from 'playwright';

const repo = fileURLToPath(new URL('..', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'gn-offline-'));
const site = join(work, 'site');
cpSync(repo, site, { recursive: true, filter: (p) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(p.slice(repo.length - 1)) });
execFileSync('git', ['init', '-q'], { cwd: site });
execFileSync('git', ['add', '-A'], { cwd: site });
// Lock one game before the download (as if a thread were mid-change when the person went
// offline): offline, the stored list must not keep it locked.
const LOCKED = 'crown';
{
  const gj = join(site, 'games.json');
  const list = JSON.parse(readFileSync(gj, 'utf8'));
  for (const g of list) if (g.path && g.path.replace(/\/$/, '') === LOCKED) g.locked = true;
  writeFileSync(gj, JSON.stringify(list, null, 2) + '\n');
  execFileSync('git', ['add', '-A'], { cwd: site });
}
const manifest = () => execFileSync('node', ['tools/offline-manifest.mjs'], { cwd: site, encoding: 'utf8' }).split('\n')[0];
console.log(manifest());

const PREFIX = '/bumper-bash-party';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.hdr': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith(PREFIX + '/')) { res.writeHead(p === PREFIX ? 301 : 404, p === PREFIX ? { location: PREFIX + '/' } : {}); return res.end(); }
    p = p.slice(PREFIX.length);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(site, p));
    if (!file.startsWith(site)) throw new Error('outside');
    const st = await stat(file);
    const etag = `"${st.size}-${st.mtimeMs}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag }); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', etag, 'cache-control': 'max-age=600' });
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
// (fonts: shared/fonts/ is the local copy sw.js serves for Google Fonts; tools/fetch-fonts.mjs)
const BASE = `http://127.0.0.1:${server.address().port}${PREFIX}/`;

// set FONTS_ONLINE=1 where Google Fonts is reachable (CI) to also require fonts offline
const FONTS_ONLINE = !!process.env.FONTS_ONLINE;
const SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// each game: how to start a match against bots/CPU once its page is up
const GAMES = {
  kart: async (p) => { await p.evaluate(() => window.__game && window.__game.beginCountdown && window.__game.beginCountdown()); },
  boxfire: async (p) => { await p.locator('text=PLAY').first().click({ timeout: 5000 }).catch(() => {}); },
  'turbo-goal': async (p) => { await p.evaluate(async () => { await window.__tg.startLocal(); window.__tg.manual(true); window.__tg.run(240); }); },
  shardfall: async (p) => { await p.waitForFunction(() => window.__sf && window.__sf.R, null, { timeout: 30000 }); await p.evaluate(() => { window.__sf.launch(); }); await sleep(1500); await p.evaluate(() => window.__sf.ff(5)); },
  'wobble-rush': async (p) => { await p.evaluate(() => window.__wrStart({ show: 'single' })); },
  crown: async (p) => { await p.evaluate(() => { window.CS.startLocal(); window.CS.setSpeed(40); }); },
  throwdown: async (p) => { await p.evaluate(() => { window.__td.startFight({ kind: 'cpu', cpu: [true, true] }); window.__td.step(600); }); },
  longshot: async (p) => {
    await p.locator('text=Quick launch').first().click({ timeout: 5000 });
    await sleep(2500);
    for (const w of ['apple', 'dog', 'paris']) { await p.keyboard.type(w); await p.keyboard.press('Enter'); await sleep(600); }
  },
  popoff: async (p) => {
    await p.locator('text=PLAY').first().click({ timeout: 5000 });
    await sleep(3000);
    for (const w of ['apple', 'banana']) { await p.keyboard.type(w); await p.keyboard.press('Enter'); await sleep(800); }
  },
  music: null,
};

let failed = false;
const fail = (msg) => { failed = true; console.log('  FAIL ' + msg); };

async function open(engine, profile, offline) {
  const opts = { viewport: { width: 1100, height: 700 }, serviceWorkers: 'allow', offline };
  if (engine === 'chromium') opts.args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  return pw[engine].launchPersistentContext(profile, opts);
}

// loads a page and collects errors + failed requests for files of this site
async function visit(ctx, url, wait = 5000) {
  const p = await ctx.newPage();
  const errs = [], miss = [];
  p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  p.on('requestfailed', (r) => {
    const u = r.url();
    if (u.startsWith(BASE) && !/games\.json\?t=/.test(u)) miss.push(u.slice(BASE.length));
    else if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u) && FONTS_ONLINE) miss.push('font ' + u.slice(0, 80));
  });
  p.on('response', (r) => { const u = r.url(); if (u.startsWith(BASE) && r.status() >= 400 && !/games\.json\?t=/.test(u)) miss.push(u.slice(BASE.length) + ' ' + r.status()); });
  try { await p.goto(url, { timeout: 30000 }); } catch (e) { errs.push('load: ' + e.message.split('\n')[0]); }
  await sleep(wait);
  return { p, errs, miss };
}

for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ['webkit', 'chromium']) {
  console.log(`\n== ${engine}`);
  const profile = join(work, 'profile-' + engine);
  // 1. online: download everything
  let ctx = await open(engine, profile, false);
  {
    const { p, errs } = await visit(ctx, BASE, 1500);
    await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(async () => { await p.reload(); await sleep(1500); });
    await p.click('#offl');
    await p.waitForSelector('#off-go:not([disabled])', { timeout: 20000 });
    const t0 = Date.now();
    await p.click('#off-go');
    await p.waitForSelector('#off-go.done', { timeout: 180000 }).catch(() => fail('download did not finish: ' + (errs.join('; '))));
    console.log(`  downloaded in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${await p.textContent('#offbox .lead')}`);
    if (errs.length) fail('hub errors: ' + errs.join('; '));
  }
  await ctx.close();

  // 2-3. cold start with no network
  ctx = await open(engine, profile, true);
  {
    const { p, errs, miss } = await visit(ctx, BASE, 4000);
    const hub = await p.evaluate(() => ({
      cards: document.querySelectorAll('#cards .card').length,
      ready: document.querySelector('#offl') && document.querySelector('#offl').classList.contains('ready'),
      font: document.fonts ? document.fonts.check('20px "Lilita One"') : 'n/a',
    })).catch((e) => ({ err: e.message }));
    console.log('  hub offline:', JSON.stringify(hub));
    if (!hub.cards) fail('hub did not show the games offline');
    if (!hub.ready) fail('hub does not say ready after restart');
    if (errs.length || miss.length) fail('hub: ' + [...errs, ...miss].join('; '));
    const locks = await p.evaluate(() => document.querySelectorAll('#cards .card').length && [...document.querySelectorAll('#cards .card')].filter((c) => c.textContent.includes('🔒')).length);
    if (locks) fail(`hub shows ${locks} locked game(s) offline`);
    await p.close();
  }
  {
    // the game locked online must open offline without ?dev
    const { p } = await visit(ctx, BASE + LOCKED + '/', 4000);
    const lockedPage = await p.evaluate(() => !!document.getElementById('fe-lock'));
    console.log(`  ${LOCKED} locked online, offline: ${lockedPage ? 'STILL LOCKED' : 'playable ✓'}`);
    if (lockedPage) fail(LOCKED + ' stays locked offline');
    await p.close();
  }
  for (const [g, play] of Object.entries(GAMES)) {
    const heavy = /boxfire|throwdown|shardfall/.test(g);
    const { p, errs, miss } = await visit(ctx, BASE + g + '/?dev', heavy ? 12000 : 6000);
    let started = 'loaded';
    if (play) {
      try { await play(p); started = 'played'; } catch (e) { errs.push('start: ' + e.message.split('\n')[0]); }
      await sleep(4000);
    }
    const shown = await p.evaluate(() => ({ dead: document.body.innerText.includes('was not downloaded yet'), boot: !!document.getElementById('fe-boot') })).catch(() => ({}));
    if (shown.dead) errs.push('offline fallback page shown');
    if (SHOTS) await p.screenshot({ path: join(SHOTS, `${engine}-${g}.jpg`), type: 'jpeg', quality: 50 }).catch(() => {});
    console.log(`  ${g.padEnd(12)} ${started}${shown.boot ? ' (boot screen still up)' : ''}${errs.length || miss.length ? '  ✗ ' + [...errs, ...miss].slice(0, 6).join('; ') : '  ✓'}`);
    if (errs.length || miss.length) failed = true;
    await p.close();
  }
  // online room while offline: must say it needs internet
  {
    const { p } = await visit(ctx, BASE + 'popoff/?dev', 3000);
    const msg = await p.evaluate(async () => { const m = await import('../shared/netkit.js'); try { await m.joinRoom({ prefix: 'x', code: 'ABCDE' }); return 'joined?'; } catch (e) { return e.message; } });
    console.log('  online room offline:', msg.slice(0, 60) + '…');
    if (!/needs internet/.test(msg)) fail('online room did not say it needs internet');
    await p.close();
  }
  await ctx.close();

  // 4. updates still arrive
  const marker = `/* update-check ${engine} ${Date.now()} */`;
  const f = join(site, 'shared/brand.js');
  writeFileSync(f, readFileSync(f, 'utf8') + '\n' + marker + '\n');
  execFileSync('git', ['add', '-A'], { cwd: site });
  manifest();
  ctx = await open(engine, profile, false);
  {
    const { p } = await visit(ctx, BASE, 1000);
    // the hub re-syncs a few seconds after it opens
    const ok = await p.waitForFunction(() => document.querySelector('#offl').classList.contains('ready'), null, { timeout: 60000 }).then(() => true, () => false);
    await sleep(1000);
    await ctx.setOffline(true);
    const got = await p.evaluate(async () => (await (await fetch('shared/brand.js')).text()).slice(-200));
    const updated = ok && got.includes(marker);
    console.log('  update after going online:', updated ? 'picked up ✓' : 'NOT picked up');
    if (!updated) fail('stored copy did not update');
  }
  await ctx.close();
}

server.close();
rmSync(work, { recursive: true, force: true });
console.log(failed ? '\nOFFLINE CHECK FAILED' : '\nOFFLINE CHECK PASSED');
process.exit(failed ? 1 : 0);
