// All prompts, in a stable order (the daily seed depends on this order: only ever append).
import b1 from './bank1.js';
import b2 from './bank2.js';
import b3 from './bank3.js';
import b4 from './bank4.js';
export const BANK = [...b1, ...b2, ...b3, ...b4];
