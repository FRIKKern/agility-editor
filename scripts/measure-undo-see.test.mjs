// For a measurement, never merged. That the p-see rounds of measure-undo.mjs are judged by their limits. No browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeSee, NOT, SEE, SEEN, seeOf } from './measure-undo-see.mjs';

/** The p-see rounds: in so many of each arm the page was put back, and p-see lost by it. `more` is every arm's. */
const see = (how, mend, along, more = {}) => SEE.map((arm) => {
  const back = { without: 0, mend, along }[arm], forced = how === 'forced';
  return { how, arm, rounds: SEEN, inGap: forced ? SEEN : NOT, px: 0, failed: 0, went: arm === 'without' ? 0 : SEEN,
    back, lost: forced ? back : NOT, ...more };
});

test('p-see: the cause is shown only where p-see was lost by it, and is not lost with 57ff91b3', () => {
  const says = (/** @type {object[]} */ all, /** @type {Record<string, object>} */ other = {}) =>
    judgeSee(all.map((row) => ({ ...row, ...other[row.arm] })));
  const shown = see('forced', 18, 0);
  assert.match(says(shown), /CAUSE SHOWN and mended.*p-see lost: 18 of 20, with 57ff91b3 0 of 20, without #1101 0/);
  // The reader's rows: p-see still lost in 20 of 20, the focus on in 1 of 20, and 1 of 20 against 0.
  assert.match(says(shown, { along: { lost: 20 } }), /: NOT MENDED/);
  assert.match(says(see('forced', 18, 0, { lost: 20 })), /: NOT MENDED/);
  assert.match(says(shown, { mend: { went: 1 } }), /VOID, the focus went on in only 1 of 20 rounds of mend/);
  assert.match(says(shown, { along: { went: 9 } }), /VOID, the focus went on in only 9 of 20 rounds of along/);
  assert.match(says(see('forced', 1, 0)), /: NOT SHOWN, fewer than 6 rounds may be chance/);
  assert.match(says(see('wheel', 1, 0)), /: NOT SHOWN/);
  // At the limits.
  assert.match(says(see('forced', 5, 0)), /: NOT SHOWN/);
  assert.match(says(see('forced', 6, 0), { mend: { went: 10 } }), /CAUSE SHOWN/);
  // Lost for another reason, or not lost at all.
  assert.match(says(shown, { mend: { back: 0 } }), /: LOST, but not because/);
  assert.match(says(shown, { mend: { lost: 0 } }), /: PUT BACK, but p-see is not lost/);
  assert.match(says(shown, { without: { lost: 18 } }), /: LOST WITHOUT #1101 TOO/);
  assert.match(says(see('forced', 0, 0), { along: { lost: 20 } }), /: LOST ONLY WITH 57ff91b3/);
  assert.match(says(shown, { mend: { lost: NOT } }), /: VOID, p-see was not looked for/);
});

test('the wheel does not measure whether p-see is lost, and says so', () => {
  const wheel = { arm: 'mend', went: true, back: 40 }, row = seeOf('wheel', 'mend', [wheel, wheel]);
  assert.deepEqual([row.lost, row.inGap, row.back], [NOT, NOT, 2]);
  const forced = seeOf('forced', 'mend', [{ ...wheel, gap: true, lost: false }, { arm: 'mend', failed: 'x' }]);
  assert.deepEqual([forced.lost, forced.inGap, forced.failed], [0, 1, 1]);
  const told = judgeSee(see('wheel', 18, 0));
  assert.match(told, /: PUT BACK, and never with 57ff91b3\..* p-see lost: not measured$/);
  assert.match(judgeSee(see('wheel', 18, 2)), /: PUT BACK, with 57ff91b3 too/);
  assert.doesNotMatch(told, /CAUSE SHOWN/);
});

test('p-see: seen and mended, still there, never seen, or void', () => {
  assert.match(judgeSee(see('forced', 18, 0)), /CAUSE SHOWN and mended\. .* 18 of 20 .* 57ff91b3 in 0 of 20/);
  assert.match(judgeSee(see('forced', 18, 3)), /NOT MENDED/);
  assert.match(judgeSee(see('wheel', 0, 0)), /NOT SEEN/);
  assert.match(judgeSee(see('forced', 18, 0, { inGap: 9 })), /VOID, the gap was met 9 and 9/);
  assert.match(judgeSee(see('wheel', 1, 0, { went: 0 })), /VOID, the focus went on in only 0 of 20 .*mend and 0/);
  assert.match(judgeSee(see('wheel', 1, 0, { rounds: 17 })), /VOID, too few/);
});
