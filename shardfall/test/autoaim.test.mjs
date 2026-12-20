// Auto-aim accuracy check: node shardfall/test/autoaim.test.mjs
// Each hero auto-shoots (the F key / tap-to-shoot path) at a target strafing sideways at full speed
// in an open area. Prints the share of shots that hit and fails if any hero falls below its floor.
import { Game } from '../src/sim.js';
import { HERO_IDS, mapsForMode, HEROES } from '../src/data.js';

// floors are about 80% of what the solver achieves now, so a regression shows up clearly
const FLOOR = { lob: 0.5, slash: 0.5, default: 0.45 };
let failed = false;
for (const hero of HERO_IDS) {
  let shots = 0, hitTicks = 0;
  for (const tgt of ['tusk', 'vex', 'nova', 'tide']) {
    const g = new Game({ mode: 'knockout', map: mapsForMode('knockout')[1], players: [{ id: 1, name: 'a', hero, team: 0, human: true }, { id: 2, name: 'b', hero: tgt, team: 1, human: true }] });
    const A = g.byId(1), B = g.byId(2), G = g.grid, dt = 1 / 30;
    const cx = Math.floor(G.w / 2) - 4, cy = Math.floor(G.h / 2);
    for (let y = cy - 6; y <= cy + 6; y++) for (let x = cx - 2; x <= cx + 9; x++) G.set(x, y, '.');
    const range = HEROES[hero].attack.range || 3;
    A.x = cx + 0.5; A.y = cy + 0.5; B.x = A.x + Math.min(range, 6) * 0.8; B.y = A.y; A.invulnT = B.invulnT = 0; g.forced(A); g.forced(B);
    for (let t = 0; t < 16 && !g.over; t += dt) {
      B.hp = B.maxHp; B.invulnT = 0;
      const dir = Math.floor(t / 2.5) % 2 ? 1 : -1; // strafe, turning around every 2.5 s
      g.update(dt, new Map([[1, { mx: 0, my: 0, fire: true, auto: true }], [2, { mx: 0, my: dir }]]));
      let hit = false;
      for (const e of g.events) { if (e.e === 'shot' && e.id === 1) shots++; if (e.e === 'dmg' && e.by === 1 && e.n > 0) hit = true; }
      if (hit) hitTicks++;
      g.events.length = 0;
    }
  }
  const rate = hitTicks / Math.max(1, shots), type = HEROES[hero].attack.type;
  const floor = FLOOR[type] ?? FLOOR.default;
  const ok = rate >= floor; if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${hero.padEnd(6)} ${type.padEnd(6)} hit ${(rate * 100).toFixed(0)}% of ${shots} shots (floor ${floor * 100}%)`);
}

// Target rules: auto-aim only picks enemies the player can see on their own screen.
{
  const mk = () => {
    const g = new Game({ mode: 'knockout', map: 'meadow', players: [{ id: 1, name: 'a', hero: 'nova', team: 0, human: true }, { id: 2, name: 'b', hero: 'tusk', team: 1, human: true }, { id: 3, name: 'c', hero: 'tusk', team: 1, human: true }] });
    return [g, g.byId(1), g.byId(2), g.byId(3)];
  };
  const deg = (a) => Math.round(((a * 180 / Math.PI) % 360 + 360) % 360);
  const rule = (name, ok) => { if (!ok) failed = true; console.log(`${ok ? 'ok  ' : 'FAIL'} rule: ${name}`); };
  // a screen showing 6 tiles either side of x=15.5 and rows 5..13 (wider at the top, like the real camera)
  const view = [5, 13, 8.5, 22.5, 9.5, 21.5];
  {
    // B is close but off the left edge of the screen, C is further but on screen: shoot C
    const [g, A, B, C] = mk(); g.setPos(A, 14.5, 8.5); g.setPos(B, 7.5, 8.5); g.setPos(C, 22, 8.5); A.face = Math.PI;
    rule('skips a nearer enemy that is off screen', deg(g.resolveAim(A, { auto: true, view }, false).a) === 0);
    rule('without a view (tests, bots) the nearest enemy still counts', deg(g.resolveAim(A, { auto: true }, false).a) === 180);
  }
  {
    // the only enemies are off screen: don't turn toward them, shoot where you face
    const [g, A, B, C] = mk(); g.setPos(A, 15.5, 8.5); g.setPos(B, 15.5, 2.5); g.setPos(C, 25.5, 8.5); A.face = Math.PI / 2;
    rule('never turns toward enemies off screen', deg(g.resolveAim(A, { auto: true, view }, false).a) === 90);
  }
  {
    // out of range but on screen: turn toward them
    const [g, A, B, C] = mk(); g.setPos(A, 9.5, 12.5); g.setPos(B, 20.5, 12.5); g.setPos(C, 30.5, 1.5); A.face = Math.PI;
    rule('turns toward an on-screen enemy that is out of range', deg(g.resolveAim(A, { auto: true, view }, false).a) === 0);
  }
  {
    // B hides in a bush 3 tiles away (bushes at x 11-12, row 9), C stands in the open: shoot C
    const [g, A, B, C] = mk(); g.setPos(A, 15.5, 9.5); g.setPos(B, 12.5, 9.5); g.setPos(C, 19.5, 9.5);
    g.update(1 / 60, new Map()); B.revealT = 0;
    rule('ignores an enemy hidden in a bush', !g.visibleTo(0, B) && deg(g.resolveAim(A, { auto: true, view }, false).a) === 0);
  }
}
process.exit(failed ? 1 : 0);
