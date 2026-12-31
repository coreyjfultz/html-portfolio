import test from 'node:test';
import { sweep } from './bots.js';

// Whole campaigns, split by party size so the files run side by side.
for (const n of [1, 2, 5]) for (const init of ['party', 'classic']) {
  test(`${n} heroes, ${init} turns: campaigns always finish`, () => { sweep(n, init); });
}
