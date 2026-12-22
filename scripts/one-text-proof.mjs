// That scripts/one-text-run.mjs can be trusted in the browser. The right result of every case is put on the page by
// hand and must pass; wrong ones must not. Then each way of measuring is tried where the page can do the thing already:
// inside one paragraph. A red case is then red for what the page does, not for how it is measured.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { between, blocksOf } from '../test-support/one-text-blocks.mjs';
import { ABOVE, BELOW, judge, textOf, tidy } from '../test-support/one-text-judge.mjs';
import { backAndForth, JOURNEY_CASES, TEN } from '../test-support/one-text-journeys.mjs';
import { KEY_CASES, step, WORDS } from '../test-support/one-text-keys.mjs';
import { pasteCases } from '../test-support/one-text-pastes.mjs';
import { author, SHIFT } from '../test-support/one-text-tab.mjs';

/** @typedef {import('../test-support/one-text-judge.mjs').Unit} Unit */
const cases = [...pasteCases(), ...KEY_CASES, ...JOURNEY_CASES];
/** The page with other words in the first paragraph that has two, after the one above.
 * @param {Unit[]} want @param {(words: string[]) => string[]} change */
const reword = (want, change) => {
  const at = want.findIndex((unit, i) => i > 1 && textOf(unit).includes(' '));
  return want.with(at, { text: change(textOf(want[at]).split(' ')).join(' ') });
};
/** Wrong results of a page: name, the change, and what must be counted. */
const WRONG = /** @type {[string, (want: Unit[]) => Unit[], 'lost' | 'moved'][]} */ ([
  ['a lost word', (want) => reword(want, (words) => words.slice(1)), 'lost'],
  ['two words swapped', (want) => reword(want, ([a, b, ...rest]) => [b, a, ...rest]), 'moved'],
  ['a deleted neighbour', (want) => want.slice(0, -1), 'lost'],
]);

describe('measured by hand', { concurrency: 3 }, () => {
  for (const part of [0, 1]) test(`right results pass, ${part + 1} of 2`, { timeout: 400000 }, async (t) => {
    const page = await author(t);
    for (const each of cases.filter((_, i) => i % 2 === part)) await t.test(`${each.name}, ${each.place}`, async () => {
      await page.fresh(each.hand ?? blocksOf(each.want), each.values);
      const got = await page.found(false), verdict = judge(each.want, got, each.rule);
      assert.deepEqual([...verdict.why, ...await each.after?.(got, page) ?? []], [],
        JSON.stringify([got.page.map((one) => one.runs), got.saved.map((one) => one.runs)]).slice(0, 3000));
    });
    for (const [name, change, count] of WRONG) for (const each of cases.filter((one) => one.place === 'middle'
      && ['L1', 'L4', 'L7'].includes(one.name))) await t.test(`${each.name}: ${name} is refused`, async () => {
      if (part) return;
      await page.fresh(blocksOf(change(each.want)));
      const verdict = judge(each.want, await page.found(false), each.rule);
      assert.ok(!verdict.passed && verdict[count] > 0, JSON.stringify(verdict));
    });
  });

  test('ways of measuring, inside one paragraph', { timeout: 400000 }, async (t) => {
    const page = await author(t);
    await t.test('a note in view is read, and nothing new is read when nothing is said', async () => {
      await page.fresh(between(WORDS));
      await page.open(WORDS, { right: 0 });
      const before = await page.notes();
      await page.hit('ArrowRight');
      assert.deepEqual((await page.notes()).filter((each) => !before.includes(each)), []);
      await page.hit('k', 2);
      const linked = await page.notes();
      assert.match(linked.filter((each) => !before.includes(each)).join(), /Select the words to link/);
      assert.equal(await page.writable(), true);
      await page.hit('Escape');
      assert.equal(await page.writable(), false, 'a closed text is seen to be closed');
    });
    await t.test('the caret keeps its place on the way to the next line', async (s) => {
      const two = 'The first line of a single paragraph\nis followed by a second one like it';
      for (const [key, at, line] of /** @type {[string, number, number][]} */ ([['ArrowDown', 14, 1],
        ['ArrowUp', two.indexOf('\n') + 15, 0]])) {
        await page.fresh(between(two));
        const got = await step(page, two, at, key, two, line);
        s.diagnostic(JSON.stringify(got));
        assert.deepEqual(got.why, []);
        assert.ok(got.px >= 0 && got.letters <= 1);
      }
      await page.fresh(between(two));
      await page.open(two, { at: 14, right: 14 });
      const start = await page.letter(two, 14), far = await page.letter(two, 20);
      assert.ok(far.inPage - start.inPage > 3 * start.letter, 'and a caret six letters off is seen to be');
    });
    await t.test('undo and redo stop at every step', async (s) => {
      await page.fresh(between(WORDS));
      await page.copy({ plain: 'pasted words ' });
      await page.open(WORDS, { right: 9 });
      const { log, ...row } = await backAndForth(page, [() => page.type('now '), () => page.hit('Enter', SHIFT),
        () => page.paste()], [3]);
      s.diagnostic(JSON.stringify({ ...row, log }));
      assert.deepEqual(row.why, []);
    });
    await t.test('no letter is lost on the way to the page', async (s) => {
      await page.fresh(between(''));
      await page.open('');
      s.diagnostic(`${await page.race(TEN.join('\n'), 25, SHIFT)} ms a key`);
      const got = await page.found(), want = [ABOVE, TEN.join('\n'), BELOW];
      assert.deepEqual(got.page.slice(1).map((each) => tidy(each.text)), want);
      assert.deepEqual(got.saved.slice(1).map((each) => tidy(each.text)), want);
    });
  });
});
