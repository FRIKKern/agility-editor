// When a page in a case of the author's words is at rest: also on a machine so busy that the page stands still for a
// while, and in an app that waits before it saves.
import { equal, ok, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { atRest } from '../test-support/text-owner-order.mjs';

/** An app that saves 350 ms after an edit by its own clock, which stands still while the page does. `stalls`: how long
 * the page stands still at the look that comes `after` ms after the edit. @param {{ after?: number, stalls?: number,
 *   says?: boolean, wait?: number }} how `says`: it lets it be seen that it is about to save */
function app({ after = Infinity, stalls = 0, says = false, wait = 350 }) {
  const start = performance.now();
  let lost = 0, saves = 0, looks = 0;
  const own = () => performance.now() - start - lost;
  return { get saves() { return saves; }, get looks() { return looks; },
    async look() {
      looks += 1;
      // What is seen is from before the page stood still.
      const seen = { now: String(saves), busy: false, soon: says && !saves };
      if (own() > after && !lost) {
        await sleep(stalls);
        lost = stalls;
      }
      if (own() > wait) saves = 1;
      return seen;
    } };
}

test('a page that stands still while it is looked at is not at rest, and the save that waits is seen', async () => {
  const page = app({ after: 200, stalls: 900 });
  await atRest(page.look);
  equal(page.saves, 1);
});

test('an app that says it is about to save gets the time it needs', async () => {
  const page = app({ says: true, wait: 1500 });
  await atRest(page.look);
  equal(page.saves, 1);
});

test('a calm page is at rest after the time asked for, and one with a save on its way never', async () => {
  const start = performance.now();
  await atRest(async () => ({ now: '', busy: false, soon: false }), 300);
  ok(performance.now() - start >= 300);
  let looks = 0;
  await rejects(atRest(async () => {
    if (++looks > 10) throw new Error('still on its way');
    return { now: '', busy: true, soon: false };
  }, 100), /still on its way/);
});
