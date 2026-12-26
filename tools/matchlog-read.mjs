#!/usr/bin/env node
// Reads a "last games" file a player sent from a game (shared/matchlog.js) and prints what happened in
// plain numbers: the result, how they played, every knockout that involved them, and a map of where they
// were knocked out. Use it when the owner drops a <game>-last-games.json into the chat.
//   node tools/matchlog-read.mjs boxfire-last-games.json            every match, summary
//   node tools/matchlog-read.mjs boxfire-last-games.json 2 --rows   match 2, plus the raw rows of the player
//   Any other game's file (kart, shardfall, wobble-rush, turbo-goal, side-kick, throwdown, popoff, longshot, tbc)
//   prints its setup, result, a count of what happened and every event in order.
// The file never belongs in the repo.
import { readFileSync } from 'node:fs';

const [file, pick, flag] = process.argv.slice(2);
if (!file) { console.log('usage: node tools/matchlog-read.mjs <file.json> [match number] [--rows]'); process.exit(1); }
const j = JSON.parse(readFileSync(file, 'utf8'));
if (j.app !== 'game-night-matchlog') { console.log('not a matchlog file'); process.exit(1); }
const i16 = (b64) => { const u8 = Uint8Array.from(Buffer.from(b64, 'base64')); return new Int16Array(u8.buffer, 0, u8.length >> 1); };
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-');
console.log(`${j.game}: ${j.matches.length} matches, exported ${j.exported}, device ${JSON.stringify(j.device)}`);

// Every game but Boxfire records through shared/lastgames.js: a list of players, rows of whole numbers whose
// meaning is spelled out in meta.frame, events with a time, and a result. Printed plainly: the setup, the
// result, how often each event happened (all, and by the players on that device), then every event in order.
if (j.game !== 'boxfire') {
  j.matches.forEach((m, idx) => {
    if (pick && +pick !== idx + 1) return;
    const M = m.meta || {}, R = m.result || {}, mine = new Set(M.me || []);
    const { players, frame, cols, ...setup } = M;
    console.log(`\n=== match ${idx + 1}: ${m.at}, ${R.secs ?? '?'}s ===`);
    console.log(`setup: ${JSON.stringify(setup)}`);
    if (players) console.log(`players: ${players.map((p) => `${p.id}=${p.name}${p.bot ? ' (bot)' : ''}${mine.has(p.id) ? ' (ON THIS DEVICE)' : ''}${p.team !== undefined ? ' team ' + p.team : ''}`).join(', ')}`);
    console.log(`result: ${JSON.stringify(R)}`);
    const who = (e) => e.id ?? e.pid ?? e.car ?? e.who ?? e.player;
    const count = {}, countMine = {};
    for (const e of m.events) { count[e.k] = (count[e.k] || 0) + 1; if (mine.has(who(e)) || mine.has(e.by)) countMine[e.k] = (countMine[e.k] || 0) + 1; }
    console.log(`events: ${Object.entries(count).map(([k, n]) => `${k} ${n}${countMine[k] ? ` (${countMine[k]} theirs)` : ''}`).join(', ') || 'none'}`);
    const f = i16(m.frames || '');
    if (f.length && cols) {
      let rows = 0, last = 0; const seen = new Map();
      for (let i = 0; i + 2 <= f.length;) { const t = f[i] / 10, n = f[i + 1]; i += 2; last = t; for (let k = 0; k < n && i + cols <= f.length; k++, i += cols) { rows++; if (mine.has(f[i])) seen.set(f[i], (seen.get(f[i]) || []).concat([[t, ...f.slice(i + 1, i + cols)]])); } }
      console.log(`rows: ${rows} over ${last}s (${M.hz}/s). Each row: ${(frame || [])[2] || ''}`);
      if (flag === '--rows') for (const [id, list] of seen) for (const r of list) console.log(`${id}\t${r.join('\t')}`);
      else for (const [id, list] of seen) console.log(`  player ${id}: ${list.length} rows; first ${JSON.stringify(list[0])}, last ${JSON.stringify(list[list.length - 1])}  (add --rows for all)`);
    }
    for (const e of m.events) { const { t, k, ...rest } = e; console.log(`  ${String(t).padStart(6)}s  ${k}  ${JSON.stringify(rest)}`); }
  });
  process.exit(0);
}

j.matches.forEach((m, idx) => {
  if (pick && +pick !== idx + 1) return;
  const M = m.meta, R = m.result || {}, me = M.me, name = (id) => (M.roster.find((r) => r.id === id) || {}).name || (id == null ? 'the arena' : '#' + id);
  console.log(`\n=== match ${idx + 1}: ${M.mode} on ${M.map} (seed ${M.seed}, size ${M.scale}), ${m.at}, ${R.secs}s, ${M.role} ===`);
  console.log(`players: ${M.roster.map((r) => `${r.name}${r.bot ? ' (bot' + (r.level ? ' ' + r.level : '') + ')' : ''} ${r.gun}+${r.backup || '-'}`).join(', ')}`);
  console.log(`controls: ${JSON.stringify(M.controls)}; bots ${M.setup.difficulty}/${M.setup.style || '-'}`);
  console.log(`result: ${R.left ? 'left early' : R.won ? 'WON' : 'lost'}${R.place ? `, place ${R.place}${R.tied ? ` (tied with ${R.tied})` : ''}` : ''}; winner ${R.winner || '-'}; me ${JSON.stringify(R.me)}`);
  const y = R.my || {};
  if (y.alive !== undefined) {
    console.log(`how they played: accuracy ${pct(y.hits, y.shots)} (${y.hits}/${y.shots}, ${y.heads} headshots), ${pct(y.shotsAiming, y.shots)} of shots while aiming; damage out ${y.dmgOut} / in ${y.dmgIn}`);
    console.log(`  time alive ${y.alive}s over ${y.lives} lives (${(y.alive / Math.max(1, y.lives)).toFixed(1)}s a life); aiming ${pct(y.aiming, y.alive)}, crouched ${pct(y.crouched, y.alive)}, sprinting ${pct(y.sprinting, y.alive)} of it`);
    console.log(`  grenades ${y.nades}, gun swaps ${y.swaps}; turned ${(y.turned * 57.3 / Math.max(1, y.alive)).toFixed(0)} degrees a second on average, ${pct(y.fastTurns, y.alive)} of the time turning fast`);
  }
  const kills = m.events.filter((e) => e.k === 'kill');
  const mine = kills.filter((e) => e.a === me && e.v !== me), deaths = kills.filter((e) => e.v === me);
  const by = (arr, f) => Object.entries(arr.reduce((o, e) => { const k = f(e); o[k] = (o[k] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
  const avg = (arr, f) => (arr.length ? (arr.reduce((s, e) => s + (f(e) || 0), 0) / arr.length).toFixed(1) : '-');
  console.log(`their knockouts (${mine.length}): by gun ${by(mine, (e) => e.w) || '-'}; average distance ${avg(mine, (e) => e.dist)} m`);
  console.log(`their deaths (${deaths.length}): to ${by(deaths, (e) => name(e.a)) || '-'}; by gun ${by(deaths, (e) => e.w || 'none') || '-'}; average distance ${avg(deaths, (e) => e.dist)} m; attacker out of their view ${pct(deaths.filter((e) => e.seen === false).length, deaths.length)}; died within 5 s of spawning ${pct(deaths.filter((e) => e.lifeSecs != null && e.lifeSecs < 5).length, deaths.length)}`);
  // rows
  const f = i16(m.frames), cols = M.cols; const rows = [];
  for (let i = 0; i + 2 <= f.length;) { const t = f[i] / 10, n = f[i + 1]; i += 2; for (let k = 0; k < n && i + cols <= f.length; k++, i += cols) if (f[i] === me) rows.push({ t, x: f[i + 1] / 100, y: f[i + 2] / 100, z: f[i + 3] / 100, yaw: f[i + 4] / 1000, pitch: f[i + 5] / 1000, fl: f[i + 6], hp: f[i + 7], w: M.weapons[f[i + 8]] }); }
  if (rows.length) {
    const alive = rows.filter((r) => r.fl & 1);
    if (!alive.length) return;
    const still = alive.filter((r, k) => k && Math.hypot(r.x - alive[k - 1].x, r.z - alive[k - 1].z) < 0.05).length;
    console.log(`rows: ${rows.length} (${M.hz}/s); standing still ${pct(still, alive.length)} of the time alive; guns in hand ${by(alive, (r) => r.w)}`);
    // where they were knocked out (D) and where they stood (.:+#) on a coarse top-down map
    const xs = alive.map((r) => r.x), zs = alive.map((r) => r.z), W = 48, H = 20;
    const x0 = Math.min(...xs), x1 = Math.max(...xs) + 0.01, z0 = Math.min(...zs), z1 = Math.max(...zs) + 0.01;
    const grid = Array.from({ length: H }, () => Array(W).fill(0));
    for (const r of alive) grid[Math.floor(((r.z - z0) / (z1 - z0)) * H)][Math.floor(((r.x - x0) / (x1 - x0)) * W)]++;
    const top = Math.max(1, ...grid.flat());
    const out = grid.map((row) => row.map((v) => (v === 0 ? ' ' : v < top * 0.1 ? '.' : v < top * 0.3 ? ':' : v < top * 0.6 ? '+' : '#')));
    for (const d of deaths) { const before = alive.filter((c) => c.t <= d.t + 0.05); const r = before[before.length - 1] || alive[0]; out[Math.min(H - 1, Math.floor(((r.z - z0) / (z1 - z0)) * H))][Math.min(W - 1, Math.floor(((r.x - x0) / (x1 - x0)) * W))] = 'D'; }
    console.log(`where they were (x ${x0.toFixed(0)}..${x1.toFixed(0)} m across, z ${z0.toFixed(0)}..${z1.toFixed(0)} m down; D = knocked out here):`);
    console.log(out.map((r) => '  |' + r.join('') + '|').join('\n'));
  }
  if (flag === '--rows') for (const r of rows) console.log(JSON.stringify(r));
  else { console.log('knockouts involving them:'); for (const e of kills.filter((e) => e.a === me || e.v === me)) console.log(`  ${String(e.t).padStart(6)}s  ${name(e.a)} -> ${name(e.v)}  ${e.w || ''}${e.head ? ' (head)' : ''}  ${e.dist ?? '?'} m${e.v === me ? `  life ${e.lifeSecs}s${e.seen === false ? ', never saw them' : ''}` : ''}`); }
});
