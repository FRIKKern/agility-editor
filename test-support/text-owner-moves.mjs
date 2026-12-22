// A move by key that is still shown when a save is answered, or when the next one starts (docs/TEXT-OWNER.md, rule 2).
import { setTimeout as sleep } from 'node:timers/promises';
import { ALT, ONE, TITLE, TWO } from './text-owner-author.mjs';
import { both } from './text-owner-saving.mjs';

const MORE = `${ONE} And more`;
const MOVED = both('a move by key is under way when the save is answered', async (a) => {
  await a.open('p1');
  a.server.answer({ after: 900 });
  await a.type(' And more');
  await a.press('Escape');
  await sleep(600);
  await a.press('ArrowDown', ALT);
  await sleep(250);
  await a.press('ArrowDown', ALT);
  await a.rest();
  return a.ends([TITLE, TWO, MORE]);
});
const STARTED = both('a move by key is under way when the next save starts', async (a) => {
  await a.open('p2');
  a.server.answer({ after: 2000 });
  await a.type(' Earlier.');
  await a.press('Escape');
  const sent = performance.now();
  await a.open('p1');
  await a.type(' And more', 30);
  await a.press('Escape');
  // The first save is answered now, and the one with these words starts.
  await sleep(Math.max(0, 1750 - (performance.now() - sent)));
  await a.press('ArrowDown', ALT);
  await sleep(500);
  await a.press('ArrowDown', ALT);
  await a.rest();
  return a.ends([TITLE, `${TWO} Earlier.`, MORE]);
});

export const MOVES = [...MOVED, ...STARTED];
