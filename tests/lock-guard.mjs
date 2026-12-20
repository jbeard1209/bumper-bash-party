// Lock guard: a pull request may only change a game's files while that game is locked on main.
// The lock is "locked": true on the game in games.json (see shared/lock.js). Lock the game in its
// own small PR first, merge that, then open the PR with the changes; the changing PR may carry the
// unlock itself, because only main's games.json is read here.
// Exempt: shared/, tests, tools and READMEs (a game's own test/, tests/, tools/ folders too),
// CI files, and folders that are not games in games.json (redirect stubs).
//   node tests/lock-guard.mjs <main's games.json> <file listing changed paths, one per line>
import { readFileSync } from 'node:fs';

export function unlockedEdits(games, files) {
  const hits = new Map();
  for (const f of files) {
    const g = games.find((x) => f.startsWith(x.path));
    if (!g || g.locked === true) continue;
    const rest = f.slice(g.path.length);
    if (/^(tests?|tools)\//.test(rest) || /^README\.md$/i.test(rest)) continue;
    if (!hits.has(g.id)) hits.set(g.id, { title: g.title, files: [] });
    hits.get(g.id).files.push(f);
  }
  return hits;
}

if (process.argv[2]) {
  const games = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const files = readFileSync(process.argv[3], 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  const hits = unlockedEdits(games, files);
  if (!hits.size) { console.log(`ok: ${files.length} changed files, no unlocked game touched`); process.exit(0); }
  for (const [id, h] of hits) {
    console.log(`::error::${h.title} (${id}) is not locked on main, but this PR changes ${h.files.length} of its files: ${h.files.slice(0, 5).join(', ')}${h.files.length > 5 ? ', ...' : ''}`);
  }
  console.log('Lock the game first: set "locked": true on it in games.json in its own PR, merge that, then re-run this check.');
  process.exit(1);
}
