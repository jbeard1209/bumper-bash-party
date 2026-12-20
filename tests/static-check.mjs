// Static check: catches the leftovers of a bad merge or a half-finished change before any browser
// runs. Takes about a second. It fails on:
//   - merge-conflict markers or a stray `debugger` in any tracked page, script or stylesheet
//   - a script, stylesheet or import that points at a file that is not there
//   - a named import that the file it comes from does not export
//   - a games.json entry without a page, or a game page without the shared lock and phone kit
//   - a game in games.json that the browser checks do not know about (so it would ship untested)
//   node tests/static-check.mjs [repo root]
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..'));
const rel = (p) => relative(root, p).split(sep).join('/');
const problems = [];
const bad = (file, msg) => problems.push(`${file}: ${msg}`);

// Not ours to check: copied libraries, generated files, and one-off authoring tools.
const SKIP_DIR = /^(\.git|node_modules|vendor|lib|tools|pose)$/; // .github is still read
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!SKIP_DIR.test(name)) walk(p); continue; }
    if (/\.(html|js|mjs|css|json|md|yml)$/.test(name)) files.push(p);
  }
})(root);

// Comments mention file names and old code all the time; never read them as code.
const noComments = (src, html) => {
  let s = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  if (html) s = s.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  return s.replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
};

const exportCache = new Map();
function exportsOf(file) {
  if (exportCache.has(file)) return exportCache.get(file);
  const src = noComments(readFileSync(file, 'utf8'));
  const names = new Set();
  let all = /export\s*\*\s*from/.test(src);
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\s*\*?|class)\s+([\w$]+)/g)) names.add(m[1]);
  // `export const A = 1, B = 2;` and destructuring: too many shapes to parse, so accept any
  // identifier that is assigned inside the statement.
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s+([\s\S]*?);/g)) {
    for (const n of m[1].matchAll(/([\w$]+)\s*(?==[^=>]|,|$|\})/g)) names.add(n[1]);
  }
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
  }
  if (/export\s+default\b/.test(src)) names.add('default');
  const out = { names, all };
  exportCache.set(file, out);
  return out;
}

const local = (spec) => spec && (spec.startsWith('./') || spec.startsWith('../'));
const target = (from, spec) => resolve(dirname(from), spec.split('?')[0].split('#')[0]);

for (const f of files) {
  const name = rel(f);
  const raw = readFileSync(f, 'utf8');
  if (/^(<{7} |={7}$|>{7} )/m.test(raw)) bad(name, 'merge-conflict markers left in the file');
  if (f.endsWith('.json')) {
    if (/(^|\/)package(-lock)?\.json$/.test(name)) continue;
    try { JSON.parse(raw); } catch (e) { bad(name, `not valid JSON (${e.message})`); }
    continue;
  }
  if (/\.(md|yml)$/.test(f)) continue; // only the conflict-marker test applies
  const html = f.endsWith('.html');
  const src = noComments(raw, html);
  if (!f.endsWith('.css') && /(^|[;{}\s])debugger\s*;/.test(src)) bad(name, 'a `debugger` statement was left in');
  if (f.endsWith('.css')) continue;

  if (html) {
    for (const m of src.matchAll(/<(?:script|link|img|source)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/g)) {
      const spec = m[1];
      if (/^(https?:|data:|blob:|#|\/\/|mailto:)/.test(spec) || spec.startsWith('/') || spec.includes('${')) continue;
      const t = target(f, spec);
      if (!existsSync(t)) bad(name, `points at ${spec}, which does not exist`);
    }
  }
  // static imports: import x from './a.js'; import { a, b as c } from './a.js'; import './a.js'
  for (const m of src.matchAll(/\bimport\s*(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s*as\s+[\w$]+)?\s*(?:from\s*)?["'](\.{1,2}\/[^"']+)["']/g)) {
    const [, def, named, spec] = m;
    if (!local(spec)) continue;
    const t = target(f, spec);
    if (!existsSync(t)) { bad(name, `imports ${spec}, which does not exist`); continue; }
    if (!/\.m?js$/.test(t)) continue;
    const ex = exportsOf(t);
    if (def && !ex.names.has('default')) bad(name, `imports a default from ${spec}, which has no default export`);
    if (named && !ex.all) {
      for (const part of named.split(',')) {
        const n = part.trim().split(/\s+as\s+/)[0].trim();
        if (n && !ex.names.has(n)) bad(name, `imports { ${n} } from ${spec}, which does not export it`);
      }
    }
  }
}

// games.json: every game has a page with the shared kit, and every browser check knows the game.
// Long Shot is a scrolling text page that sets its own touch rules, so it skips nozoom.js.
const NO_NOZOOM = new Set(['longshot']);
// TBC Study is a plain page with no game canvas to stretch, so the rotate check has nothing to measure.
const NO_ROTATE = new Set(['tbc']);
let games = [];
try { games = JSON.parse(readFileSync(join(root, 'games.json'), 'utf8')); } catch { /* reported above */ }
if (!Array.isArray(games) || !games.length) bad('games.json', 'has no games');
const seen = new Set();
const checks = ['start-button-check.mjs', 'rotate-check.mjs', 'offline-check.mjs'].map((n) => [n, readFileSync(join(root, 'tests', n), 'utf8')]);
for (const g of Array.isArray(games) ? games : []) {
  if (!g.id || !g.title || !g.path) { bad('games.json', `an entry is missing id, title or path: ${JSON.stringify(g).slice(0, 80)}`); continue; }
  if (seen.has(g.id)) bad('games.json', `${g.id} is listed twice`);
  seen.add(g.id);
  if ('locked' in g && typeof g.locked !== 'boolean') bad('games.json', `${g.id}: "locked" must be true or false, not ${JSON.stringify(g.locked)}`);
  const page = join(root, g.path, 'index.html');
  if (!existsSync(page)) { bad('games.json', `${g.id}: ${g.path}index.html does not exist`); continue; }
  const html = noComments(readFileSync(page, 'utf8'), true);
  const need = ['shared/lock.js', 'shared/safety.js'];
  if (!NO_NOZOOM.has(g.id)) need.push('shared/nozoom.js');
  for (const kit of need) if (!html.includes(kit)) bad(`${g.path}index.html`, `does not load ${kit}`);
  const key = new RegExp(`(^|[\\s{,])['"]?${g.id.replace(/[-]/g, '\\-')}['"]?\\s*:`, 'm');
  for (const [n, text] of checks) if (!(n === 'rotate-check.mjs' && NO_ROTATE.has(g.id)) && !key.test(text)) bad(`tests/${n}`, `does not cover ${g.title} (${g.id}); add it to the game list`);
}

if (problems.length) {
  for (const p of problems) console.log(`::error::${p}`);
  console.log(`static check: ${problems.length} problem${problems.length > 1 ? 's' : ''} in ${files.length} files`);
  process.exit(1);
}
console.log(`static check ok: ${files.length} files, ${games.length} games`);
