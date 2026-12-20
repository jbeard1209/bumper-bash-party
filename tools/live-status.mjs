// What players have right now. The site is whatever the last FINISHED Pages deploy published,
// which can be minutes (or, when many merges pile up, much longer) behind main. Run this before
// telling anyone a game "is locked", "is unlocked" or "is live":
//   node tools/live-status.mjs            (needs the gh CLI signed in; read-only)
// It prints, for main and for the live site, the commit and which games are locked, and says
// plainly when the two differ.
import { execFileSync } from 'node:child_process';

const REPO = process.env.REPO || 'jbeard1209/bumper-bash-party';
const gh = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 << 20 }));
const gamesAt = (sha) => JSON.parse(Buffer.from(gh(`repos/${REPO}/contents/games.json?ref=${sha}`).content, 'base64').toString('utf8'));
const locked = (games) => games.filter((g) => g.locked === true).map((g) => g.title);
const ago = (t) => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 90 ? `${m} min ago` : `${(m / 60).toFixed(1)} h ago`; };

const main = gh(`repos/${REPO}/commits/main`);
const runs = gh(`repos/${REPO}/actions/runs?per_page=40&branch=main`).workflow_runs.filter((r) => r.name === 'pages build and deployment');
const live = runs.find((r) => r.status === 'completed' && r.conclusion === 'success');
const waiting = runs.filter((r) => r.status !== 'completed').length;
if (!live) { console.log('No finished Pages deploy found in the last 40 runs on main. The site may be very stale.'); process.exit(2); }

const mainGames = gamesAt(main.sha), liveGames = gamesAt(live.head_sha);
const show = (label, sha, when, games) => {
  const l = locked(games);
  console.log(`${label}  ${sha.slice(0, 7)}  ${when}`);
  console.log(`  locked: ${l.length ? l.join(', ') : 'none'}`);
};
show('main', main.sha, `committed ${ago(main.commit.committer.date)}`, mainGames);
show('live', live.head_sha, `published ${ago(live.updated_at)}`, liveGames);

const diff = mainGames.filter((g) => (g.locked === true) !== (liveGames.find((x) => x.id === g.id)?.locked === true)).map((g) => g.title);
if (live.head_sha === main.sha) console.log('Live matches main.');
else {
  console.log(`Live is BEHIND main${waiting ? ` (${waiting} deploy${waiting > 1 ? 's' : ''} waiting or running)` : ' and no deploy is running'}.`);
  if (diff.length) console.log(`Lock state differs for: ${diff.join(', ')}. Players still have the live state above.`);
  if (waiting > 1) console.log('More than one deploy is queued: each new merge cancels the one waiting. Hold merges until this prints "Live matches main".');
}
