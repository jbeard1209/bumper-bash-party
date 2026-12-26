// Pop Off Challenge: the same 5 prompts for everyone for two weeks (was daily until Dec 19: no daily cadence). 30 seconds a prompt to type as many
// answers as you can; rarer answers score more. The result is a short code you can paste to a
// friend, and pasting theirs shows your answers side by side.
import { rng, matcherFor } from './game.js';
import { TOPICS, topicById, tierOf, answerAt, answerCount } from './data.js';
import { sfx } from './audio.js';

export const DAILY_SECS = 30;
export const PER = 5;
const POINTS = { classic: 1, solid: 2, rare: 3, deep: 5 };
const SLOTS = [['things'], ['food'], ['geo', 'nature'], ['words'], ['pop', 'sports', 'everyday']];

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// the current challenge is named by the day its two weeks start (Mondays, every 14 days from 5 Jan 2026,
// the same weeks as Bolt Brawl's Featured mode). Kept as YYYY-MM-DD so result codes keep their shape.
export function todayKey(d = new Date()) {
  const day = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(2026, 0, 5)) / 864e5);
  return ymd(new Date(2026, 0, 5 + Math.floor(day / 14) * 14));
}
// "Dec 14 – 27" for a challenge key
export function spanOf(key) {
  const a = new Date(key + 'T12:00:00'), b = new Date(a); b.setDate(b.getDate() + 13);
  const f = (x, m) => x.toLocaleDateString('en-US', m ? { month: 'short', day: 'numeric' } : { day: 'numeric' });
  return `${f(a, true)} – ${f(b, a.getMonth() !== b.getMonth())}`;
}
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

// the day's prompts: one from each slot, never a letter twist, only lists with room to show off
export function dailyTopics(key = todayKey()) {
  const r = rng(hash('popoff-daily-' + key));
  return SLOTS.map((groups) => {
    const opts = TOPICS.filter((t) => groups.includes(t.group) && !t.letter && t.answers.length >= 25).sort((a, b) => (a.id < b.id ? -1 : 1));
    return opts[Math.floor(r() * opts.length)].id;
  });
}
export const pointsFor = (topic, i) => POINTS[tierOf(answerAt(topic, i).rank).id] || 1;
export function scoreOf(topicIds, answers) {
  return answers.reduce((s, list, k) => s + list.reduce((a, i) => a + pointsFor(topicById(topicIds[k]), i), 0), 0);
}

// result <-> code: POPOFF:2026-12-18:42:3.f.1a_..._...  (answer positions in base 36)
export function encode(key, answers) {
  return `POPOFF:${key}:${scoreOf(dailyTopics(key), answers)}:${answers.map((l) => l.map((i) => i.toString(36)).join('.')).join('_')}`;
}
export function decode(text) {
  const m = String(text || '').match(/POPOFF:(\d{4}-\d\d-\d\d):(\d+):([0-9a-z._]*)/i);
  if (!m) return null;
  const key = m[1]; const ids = dailyTopics(key);
  const parts = m[3].split('_');
  const answers = ids.map((id, k) => { const t = topicById(id); const seen = new Set();
    return (parts[k] || '').split('.').filter(Boolean).map((x) => parseInt(x, 36)).filter((i) => Number.isInteger(i) && i >= 0 && i < answerCount(t) && !seen.has(i) && seen.add(i)); });
  return { key, answers, score: scoreOf(ids, answers) };
}
export function shareText(key, answers) {
  const ids = dailyTopics(key);
  return `🎈 Pop Off Challenge, ${spanOf(key)}\n⭐ ${scoreOf(ids, answers)} points\n${ids.map((id, k) => `${topicById(id).emoji} ${answers[k].length}`).join(' · ')}\n${encode(key, answers)}`;
}

const store = (key) => `po_daily_${key}`;
export function savedResult(key = todayKey()) { try { const v = JSON.parse(localStorage.getItem(store(key))); return v && Array.isArray(v.answers) ? v : null; } catch (e) { return null; } }
function saveResult(key, answers) { try { localStorage.setItem(store(key), JSON.stringify({ answers })); } catch (e) { /* private mode */ } }

// ---------------------------------------------------------------- the round itself
// ui: { $, esc, screen, fx, flash(html, cls), done() }
export function playDaily(ui) {
  const key = todayKey(), ids = dailyTopics(key);
  const answers = ids.map(() => []);
  let k = -1, end = 0, timer = 0, raf = 0, phase = 'intro';
  const { $, esc } = ui;

  ui.screen(`<div class="dly">
    <div class="dh"><span class="em"></span><div class="tx"><small></small><b></b></div><div class="pts"><b>0</b><small>points</small></div></div>
    <div class="tbar"><i></i></div>
    <div class="dsecs"></div>
    <div class="dchips"></div>
    <div class="dnote"></div>
    <form class="dbar" autocomplete="off"><input class="dans" enterkeyhint="send" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Type an answer…" maxlength="60"><button class="btn go" type="submit">GO</button></form>
    <div class="dcard"></div>
  </div>`, 'daily');
  const input = $('.dans');
  const total = () => scoreOf(ids, answers);

  function note(html, cls = '') { const n = $('.dnote'); if (n) { n.className = 'dnote ' + cls; n.innerHTML = html; } }
  function next() {
    k++;
    if (k >= ids.length) return finish();
    const t = topicById(ids[k]);
    phase = 'intro';
    $('.dh .em').textContent = t.emoji; $('.dh small').textContent = `Prompt ${k + 1} of ${ids.length}`; $('.dh b').textContent = t.prompt;
    $('.dchips').innerHTML = ''; note(''); input.value = ''; input.disabled = true;
    $('.tbar i').style.transform = 'scaleX(1)'; $('.dsecs').textContent = DAILY_SECS;
    $('.dcard').innerHTML = `<div class="tc"><div class="k">Prompt ${k + 1} of ${ids.length}</div><div class="em">${t.emoji}</div><h2>${esc(t.prompt)}</h2><div class="sub">${DAILY_SECS} seconds · as many as you can</div></div>`;
    sfx('topic');
    timer = setTimeout(() => {
      $('.dcard').innerHTML = ''; phase = 'play'; input.disabled = false; input.focus();
      end = performance.now() + DAILY_SECS * 1000; tick();
    }, 1600);
  }
  function tick() {
    const left = Math.max(0, end - performance.now());
    $('.tbar i').style.transform = `scaleX(${(left / (DAILY_SECS * 1000)).toFixed(4)})`;
    const s = Math.ceil(left / 1000); const el = $('.dsecs');
    if (el.textContent !== String(s)) { el.textContent = s; el.classList.toggle('low', s <= 5); if (s <= 3 && s > 0) sfx('tick', { hi: s === 1, v: 0.07 }); }
    if (left <= 0) return timeUp();
    raf = requestAnimationFrame(tick);
  }
  function timeUp() {
    phase = 'gap'; input.disabled = true; input.blur(); sfx('pop');
    const t = topicById(ids[k]); const got = new Set(answers[k]);
    const missed = t.answers.map((e, i) => i).filter((i) => !got.has(i));
    const pick = [missed[0], missed[Math.floor(missed.length / 2)], missed[missed.length - 1]].filter((x) => x != null);
    $('.dcard').innerHTML = `<div class="big">Time!<small>${answers[k].length} answer${answers[k].length === 1 ? '' : 's'} · ${answers[k].reduce((a, i) => a + pointsFor(t, i), 0)} points</small>${pick.length ? `<span class="ideas">Could’ve said: <b>${[...new Set(pick)].map((i) => esc(answerAt(t, i).names[0])).join('</b> · <b>')}</b></span>` : ''}</div>`;
    timer = setTimeout(next, 2300);
  }
  function submit(e) {
    e.preventDefault();
    if (phase !== 'play') return;
    const text = input.value.trim(); if (!text) return;
    const t = topicById(ids[k]);
    const r = matcherFor(t).match(text);
    const bump = () => { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); };
    if (!r.ok) {
      sfx('deny'); bump(); input.select();
      note(r.reason === 'ambiguous' ? `✗ ${esc(r.options.map((o) => o.names[0]).join(' or '))}? Type a bit more` : `✗ <b>${esc(text)}</b> isn’t on our list`, 'bad');
      return;
    }
    const i = r.entry.i;
    if (answers[k].includes(i)) { sfx('deny'); bump(); input.value = ''; note(`✗ You already said <b>${esc(r.entry.names[0])}</b>`, 'bad'); return; }
    answers[k].push(i);
    const tier = tierOf(r.entry.rank), pts = pointsFor(t, i);
    sfx(pts >= 3 ? 'rare' : 'ok', { up: Math.min(7, answers[k].length) });
    $('.dchips').insertAdjacentHTML('beforeend', `<span class="chip new ${tier.id}" style="--c:${tier.color}"><i></i>${esc(r.entry.names[0])} <span class="fx">+${pts}</span></span>`);
    $('.dchips').scrollTop = 1e6;
    $('.pts b').textContent = total();
    const pb = $('.pts'); pb.classList.remove('bump'); void pb.offsetWidth; pb.classList.add('bump');
    note(r.via === 'typo' ? `✓ ${esc(r.entry.names[0])} <small>(typo fixed)</small>` : pts >= 3 ? `✓ ${tier.name} +${pts}` : '✓', pts >= 3 ? 'gold' : 'good');
    input.value = '';
    if (pts >= 3) { const b = input.getBoundingClientRect(); ui.fx.sparkle(b.left + b.width / 2, b.top, '#ffd43b', 14); }
  }
  function finish() {
    saveResult(key, answers);
    ui.done(key);
  }
  $('.dbar').addEventListener('submit', submit);
  next();
  return () => { clearTimeout(timer); cancelAnimationFrame(raf); };
}

// ---------------------------------------------------------------- results + compare
export function resultHTML(key, mine, theirs, esc) {
  const ids = dailyTopics(key);
  const rows = ids.map((id, k) => {
    const t = topicById(id);
    const a = new Set(mine.answers[k]), b = theirs ? new Set(theirs.answers[k]) : null;
    const chip = (i, cls) => `<span class="chip ${tierOf(answerAt(t, i).rank).id} ${cls}" style="--c:${tierOf(answerAt(t, i).rank).color}"><i></i>${esc(answerAt(t, i).names[0])}${cls === 'both' ? ' 🤝' : ''}</span>`;
    const pts = (set) => { const n = [...set].reduce((s, i) => s + pointsFor(t, i), 0); return `${n} pt${n === 1 ? '' : 's'}`; };
    if (!b) return `<div class="drow"><div class="dt"><span class="em">${t.emoji}</span><b>${esc(t.prompt)}</b><span class="dp">${pts(a)}</span></div><div class="dc">${[...a].map((i) => chip(i, '')).join('') || '<span class="none">nothing this time</span>'}</div></div>`;
    return `<div class="drow vs"><div class="dt"><span class="em">${t.emoji}</span><b>${esc(t.prompt)}</b></div>
      <div class="cols"><div><small>You · ${pts(a)}</small><div class="dc">${[...a].map((i) => chip(i, b.has(i) ? 'both' : '')).join('') || '<span class="none">nothing</span>'}</div></div>
      <div><small>Them · ${pts(b)}</small><div class="dc">${[...b].map((i) => chip(i, a.has(i) ? 'both' : '')).join('') || '<span class="none">nothing</span>'}</div></div></div></div>`;
  }).join('');
  const my = scoreOf(ids, mine.answers), th = theirs ? scoreOf(ids, theirs.answers) : 0;
  const head = theirs ? `<h2>${my > th ? 'You win this one!' : my < th ? 'They win this one' : 'Dead even!'}</h2><p class="sub">You <b>${my}</b> · Them <b>${th}</b></p>` : `<h2>${my} points</h2><p class="sub">This challenge is done. New prompts ${new Date(new Date(key + 'T12:00:00').getTime() + 14 * 864e5).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}.</p>`;
  return { head, rows };
}
