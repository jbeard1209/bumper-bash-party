// Writes offline.json: every file the site serves, grouped per game, with git blob hash + size.
// The hub's "Play offline" panel downloads from this list (see shared/offline.js).
// Run from the repo root: node tools/offline-manifest.mjs   (CI does it on every push to main)
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isOfflineFile, groupOf } from '../shared/offline.js';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
const files = git('ls-files', '-co', '--exclude-standard').split('\n').filter(Boolean)
  .filter((p) => { try { return statSync(p).isFile(); } catch (e) { return false; } })
  .filter(isOfflineFile).sort();
const games = JSON.parse(readFileSync('games.json', 'utf8'));
const gameDirs = games.map((g) => g.path.replace(/\/$/, ''));
const shas = execFileSync('git', ['hash-object', '--stdin-paths'], { input: files.join('\n') + '\n', encoding: 'utf8', maxBuffer: 64 << 20 }).trim().split('\n');

const groups = { core: [] };
for (const g of gameDirs) groups[g] = [];
const all = createHash('sha1');
files.forEach((p, i) => {
  const size = statSync(p).size;
  groups[groupOf(p, gameDirs)].push([p, size, shas[i]]);
  all.update(p + shas[i]);
});

// Google Fonts stylesheets the pages link to (stored too, so text keeps its look offline).
const external = new Set();
for (const p of files) {
  if (!/\.(html|css|js)$/.test(p)) continue;
  for (const m of readFileSync(p, 'utf8').matchAll(/https:\/\/fonts\.googleapis\.com\/[^"') ]+/g)) external.add(m[0].replace(/&amp;/g, '&'));
}

const out = { version: all.digest('hex').slice(0, 16), groups, external: [...external].sort() };
writeFileSync('offline.json', JSON.stringify(out).replace(/\],\[/g, '],\n[') + '\n');
const tot = Object.values(groups).flat().reduce((s, f) => s + f[1], 0);
console.log(`offline.json: ${files.length} files, ${(tot / 1048576).toFixed(1)} MB, version ${out.version}`);
for (const [g, l] of Object.entries(groups)) console.log(`  ${g.padEnd(12)} ${String(l.length).padStart(4)} files ${(l.reduce((s, f) => s + f[1], 0) / 1048576).toFixed(1).padStart(6)} MB`);
