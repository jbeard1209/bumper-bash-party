// Copies the Google Fonts the games use into shared/fonts/ so they work offline in every browser
// (Safari would not load them from Google's servers with no internet). sw.js answers each
// fonts.googleapis.com stylesheet request with the local copy: shared/fonts/<slug>.css.
// Run from the repo root after adding a new Google Fonts link: node tools/fetch-fonts.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fontSlug } from '../shared/offline.js';

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((p) => /\.(html|css|js)$/.test(p) && !p.startsWith('tools/'));
const urls = new Set();
for (const p of files) for (const m of readFileSync(p, 'utf8').matchAll(/https:\/\/fonts\.googleapis\.com\/css2?\?[^"') ]+/g)) urls.add(m[0].replace(/&amp;/g, '&'));
// Safari's user agent gets woff2 files, which every current browser reads
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
mkdirSync('shared/fonts/files', { recursive: true });
for (const u of urls) {
  let css = await (await fetch(u, { headers: { 'user-agent': UA } })).text();
  for (const m of [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)]) {
    const name = m[1].replace('https://fonts.gstatic.com/s/', '').replace(/\//g, '-');
    if (!existsSync('shared/fonts/files/' + name)) writeFileSync('shared/fonts/files/' + name, Buffer.from(await (await fetch(m[1])).arrayBuffer()));
    css = css.replace(m[1], 'files/' + name);
  }
  writeFileSync(`shared/fonts/${fontSlug(u)}.css`, `/* local copy of ${u} */\n` + css);
  console.log(fontSlug(u));
}
