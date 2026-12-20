// Throwdown's ground game, as data: the positions, what every button does in each of them, and the
// submissions (each one real BJJ, with its real escape). The rules that use this live in sim.js.
//
// Buttons on the ground mean the same thing everywhere, so nothing has to be guessed:
//   KICK    = improve: pass / take the mount / take the back on top, escape toward your feet underneath
//   PUNCH   = strike on top, sweep (reverse the position) underneath
//   SHOOT   = submission A          SURGE = submission B         (hold DOWN for the third/fourth one)
//   BLOCK   = DEFEND: tap it while the bar is in the green to stop whatever they are doing
//             (underneath, holding it also covers up against strikes)
//   away    = stand up (on top)
// When a submission is locked in, the one caught in it escapes by pressing the buttons the screen
// asks for (each submission has its own real escape, step by step); the attacker taps their
// submission button to squeeze. The danger bar filling up is the tap.

// Positions, worst to best for the fighter on top. gp = how hard strikes land from there.
export const POSITIONS = [
  { id: 'guard', name: 'Full guard', gp: 0.55, top: 'In their guard', bot: 'Guard: they are between your legs' },
  { id: 'half', name: 'Half guard', gp: 0.8, top: 'Half guard, on top', bot: 'Half guard, underneath' },
  { id: 'side', name: 'Side control', gp: 1.0, top: 'Side control, on top', bot: 'Pinned under side control' },
  { id: 'mount', name: 'Mount', gp: 1.3, top: 'You have the mount', bot: 'Mounted: they are sitting on you' },
  { id: 'back', name: 'Back control', gp: 1.1, top: 'You have their back', bot: 'They have your back' },
];

// esc: the escape, step by step: [button, what it is]. Each step takes a few presses.
// kind: arm / choke / leg (shown on screen). power: how fast it hurts once locked in.
export const SUBS = {
  armbar:      { name: 'Armbar', kind: 'arm', power: 1.0, esc: [['block', 'Hide the elbow'], ['kick', 'Stack them'], ['grab', 'Rip the arm free']] },
  triangle:    { name: 'Triangle choke', kind: 'choke', power: 1.05, esc: [['punch', 'Hand on the hip'], ['kick', 'Posture up'], ['grab', 'Pull your head out']] },
  guillotine:  { name: 'Guillotine', kind: 'choke', power: 1.05, esc: [['punch', 'Fight the wrist'], ['kick', 'Walk to the arm side'], ['grab', 'Pop the head out']] },
  kimura:      { name: 'Kimura', kind: 'arm', power: 0.95, esc: [['grab', 'Grip your own leg'], ['block', 'Elbow tight to the ribs'], ['kick', 'Roll with the shoulder']] },
  americana:   { name: 'Americana', kind: 'arm', power: 0.9, esc: [['block', 'Bring the elbow in'], ['kick', 'Bridge'], ['grab', 'Straighten the arm out']] },
  armTriangle: { name: 'Arm-triangle choke', kind: 'choke', power: 1.05, esc: [['punch', 'Push their head away'], ['grab', 'Turn into them'], ['kick', 'Shrimp out']] },
  rnc:         { name: 'Rear-naked choke', kind: 'choke', power: 1.15, esc: [['block', 'Chin down'], ['punch', 'Two hands on the choking arm'], ['grab', 'Peel it off']] },
  ankleLock:   { name: 'Ankle lock', kind: 'leg', power: 1.0, esc: [['kick', 'Boot the foot out'], ['grab', 'Sit up into them'], ['punch', 'Break the grip']] },
  heelHook:    { name: 'Heel hook', kind: 'leg', power: 1.1, esc: [['block', 'Hide the heel'], ['kick', 'Spin with it'], ['grab', 'Pull the knee out']] },
};

// What happens to the position when a locked-in submission is escaped
//   stay          nothing changes
//   pass:N        the one who escaped (on top) passes to position N
//   recover:N     the one who escaped (underneath) recovers to position N
//   reverse:N     the one who escaped ends up on top in position N
//   scramble      both get back to their feet
// Submission menus: by role and position, [button, down held, submission, what an escape leads to]
const SUB_MENU = {
  bot: [
    [['grab', false, 'armbar', 'pass:1'], ['surge', false, 'triangle', 'stay'], ['grab', true, 'guillotine', 'pass:2'], ['surge', true, 'kimura', 'stay']],
    [['grab', false, 'kimura', 'stay'], ['surge', false, 'heelHook', 'scramble']],
    [], [], [],
  ],
  top: [
    [['grab', false, 'ankleLock', 'scramble']],
    [['grab', false, 'kimura', 'stay'], ['surge', false, 'armTriangle', 'recover:0']],
    [['grab', false, 'americana', 'recover:1'], ['surge', false, 'kimura', 'recover:1']],
    [['grab', false, 'armbar', 'reverse:0'], ['surge', false, 'armTriangle', 'recover:1'], ['grab', true, 'americana', 'stay']],
    [['grab', false, 'rnc', 'stay'], ['surge', false, 'armbar', 'recover:0']],
  ],
};

// Everything a fighter can start from here: { key, down, kind, name, t (ticks it takes), ... }
//   kind: gp (strike) / pass / back (take the back) / leave (stand up) / escape / sweep / sub / cover
// top fighter's moves, by position (KICK improves; PUNCH strikes; away stands up)
const PASS = [['Pass to half guard', 34], ['Pass to side control', 30], ['Take the mount', 36], ['Take the back', 40], null];
// underneath: KICK escapes toward your feet, PUNCH sweeps
const ESCAPE = [['Stand up', 40, 'up'], ['Recover full guard', 32, 0], ['Shrimp to half guard', 36, 1], ['Elbow-knee escape', 44, 1], ['Turn in to their guard', 50, 'turn']];
const SWEEP = [['Scissor sweep', 36, 1], ['Old-school sweep', 42, 1], null, ['Bridge and roll', 46, 0], null];
export function groundMoves(role, pos) {
  const out = [];
  if (role === 'top') {
    out.push({ key: 'punch', kind: 'gp', name: 'Strike' });
    const p = PASS[pos];
    if (p) out.push({ key: 'kick', kind: pos === 3 ? 'back' : 'pass', name: p[0], t: p[1] });
    for (const [key, down, sub, esc] of SUB_MENU.top[pos]) out.push({ key, down, kind: 'sub', sub, name: SUBS[sub].name, t: 44, esc });
    out.push({ key: 'back', kind: 'leave', name: 'Stand up', t: 16 });
    out.push({ key: 'block', kind: 'defend', name: 'Defend' });
  } else {
    const e = ESCAPE[pos]; out.push({ key: 'kick', kind: 'escape', name: e[0], t: e[1], to: e[2] });
    const s = SWEEP[pos]; if (s) out.push({ key: 'punch', kind: 'sweep', name: s[0], t: s[1], to: s[2] });
    for (const [key, down, sub, esc] of SUB_MENU.bot[pos]) out.push({ key, down, kind: 'sub', sub, name: SUBS[sub].name, t: 44, esc });
    out.push({ key: 'block', kind: 'defend', name: 'Defend / cover up' });
  }
  return out;
}
// the move a set of buttons starts (a press of key, with or without DOWN held)
export function findMove(moves, key, down) {
  return moves.find((m) => m.key === key && m.kind !== 'defend' && m.kind !== 'gp' && !!m.down === !!down)
    || (down ? moves.find((m) => m.key === key && m.kind !== 'defend' && m.kind !== 'gp' && !m.down) : null);
}

// timing: the defender's tap on BLOCK counts between these fractions of the move's length (the green zone)
export const DEF_WIN = [0.4, 0.92];
