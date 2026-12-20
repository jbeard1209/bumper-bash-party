// Party results never end level. Order, and what settled it when points alone did not:
//   Hot Seat:   still in > hearts left > right answers > less time spent answering > seat
//   Quiz Clash: points > right answers > less time spent answering > seat
// players: [{ id, score, right, time, hearts, out }] in seat order. Returns { order, why } where
// why is '' when points (or hearts) put first place clear, else what broke the tie for first.
export function rankParty(players, mode) {
  const seat = new Map(players.map((p, i) => [p, i]));
  const main = (a, b) => (mode === 'seat' ? (a.out - b.out) || (b.hearts - a.hearts) : (b.score - a.score));
  const steps = [
    [main, ''],
    [(a, b) => (b.right || 0) - (a.right || 0), 'right'],
    [(a, b) => (a.time || 0) - (b.time || 0), 'time'],
    [(a, b) => seat.get(a) - seat.get(b), 'seat'],
  ];
  const order = players.slice().sort((a, b) => { for (const [f] of steps) { const d = f(a, b); if (d) return d; } return 0; });
  let why = '';
  if (order.length > 1) for (const [f, name] of steps) { if (f(order[0], order[1])) { why = name; break; } }
  return { order, why };
}
export function tieLine(why, winner, mode) {
  const level = mode === 'seat' ? 'Level on hearts' : 'Level on points';
  if (why === 'right') return `${level}: ${winner} got more right`;
  if (why === 'time') return `${level} and right answers: ${winner} answered faster`;
  if (why === 'seat') return `Level on everything: ${winner} sat first`;
  return '';
}
