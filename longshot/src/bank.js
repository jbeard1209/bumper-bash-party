// All prompts, in a stable order (the daily seed depends on this order: only ever append, then update DAILY_POOL in main.js).
import b1 from './bank1.js';
import b2 from './bank2.js';
import b3 from './bank3.js';
import b4 from './bank4.js';
import b5 from './bank5.js';
import b6 from './bank6.js';
import b7 from './bank7.js';
import b8 from './bank8.js';
import b9 from './bank9.js';
import b10 from './bank10.js';
import b11 from './bank11.js';
import AL, { WRONG } from './alias.js';
export const BANK = [...b1, ...b2, ...b3, ...b4, ...b5, ...b6, ...b7, ...b8, ...b9, ...b10, ...b11];
// leading words people often type that the list leaves off ("Lake Superior", "Sea of Japan", "Mount Everest")
const PRE = { lake: ['lake', 'loch', 'lough', 'lac'], sea: ['sea of', 'the'], river: ['river', 'the river', 'the'], mountain: ['mount', 'mt', 'mont', 'the'], island: ['isle of', 'island of', 'the'], desert: ['the'], moon: ['the'] };
const NAMES = new Set('hp starwars simpsons mario president painter scientist composer author philosopher explorer romanemp monarch ukpm'.split(' '));
for (const P of BANK) {
  if (NAMES.has(P.id)) P.names = true;
  if (P.id === 'videogame') P.strip = (P.strip ? P.strip + ',' : '') + '2,3,4,5,6,7,8,ii,iii,iv,v,remastered,remake';
  if (PRE[P.id]) P.strip = (P.strip ? P.strip + ',' : '') + PRE[P.id].map((w) => '^' + w).join(',');
  if (P.id === 'groupname') P.ofHead = true; if (AL[P.id]) P.al = AL[P.id]; if (WRONG[P.id]) P.w = (P.w || '') + '\n' + WRONG[P.id]; }
