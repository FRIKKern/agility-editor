// That scripts/one-text-run.mjs can be trusted in the browser. The right result of every case is put on the page by
// hand and must pass; wrong ones must not. Then each way of measuring is tried where the page can do the thing already:
// inside one paragraph. A red case is then red for what the page does, not for how it is measured.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { between, blocksOf } from '../test-support/one-text-blocks.mjs';
import { ABOVE, BELOW, judge, textOf, tidy } from '../test-support/one-text-judge.mjs';
import { groupsOf } from '../test-support/one-text-all.mjs';
import { backAndForth, TEN } from '../test-support/one-text-journeys.mjs';
import { step, WORDS } from '../test-support/one-text-keys.mjs';
import { PHONE } from '../test-support/one-text-phone.mjs';
import { author, SHIFT } from '../test-support/one-text-tab.mjs';

/** @typedef {import('../test-support/one-text-judge.mjs').Unit} Unit */
/** @typedef {Record<string, number[]> | undefined} PhoneLayout */
const cases = groupsOf().flatMap(([, list]) => list);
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
      await page.fresh(each.hand ?? blocksOf(each.want), each.values, each.handPhone);
      const got = await page.found(false), verdict = judge(each.want, got, each.rule);
      assert.deepEqual([...verdict.why, ...await each.after?.(got, page) ?? []], [],
        JSON.stringify([got.page.map((one) => one.runs), got.saved.map((one) => one.runs)]).slice(0, 3000));
    });
    if (part) return;
    for (const [name, change, count] of WRONG) for (const each of cases.filter((one) => one.place === 'middle'
      && ['L1', 'L4', 'L7'].includes(one.name))) await t.test(`${each.name}: ${name} is refused`, async () => {
      await page.fresh(blocksOf(change(each.want)));
      const verdict = judge(each.want, await page.found(false), each.rule);
      assert.ok(!verdict.passed && verdict[count] > 0, JSON.stringify(verdict));
    });
    const phone = cases.find((one) => one.name === 'P2');
    if (phone) for (const [name, layout] of /** @type {[string, PhoneLayout][]} */ ([
      ['a dropped phone layout', undefined],
      ['a phone layout with one block moved', { ...phone.handPhone, below: [1, 1, 3, 9], last: [11, 1, 13, 9] }]]))
      await t.test(`${name} is refused`, async () => {
        await page.fresh(phone.hand, undefined, layout);
        const got = await page.found(false);
        assert.ok(judge(phone.want, got).passed, 'the words are right');
        assert.ok((await phone.after(got, page)).some((why) => /nobody touched/.test(why)));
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
    for (const late of [0, 300]) await t.test(`no letter is lost on the way, answers ${late} ms late`, async (s) => {
      await page.fresh(between(''));
      await page.open('');
      const answer = await page.slow(late);
      assert.ok(late ? answer >= late : answer < 200, `an answer took ${answer} ms`);
      s.diagnostic(`${await page.race(TEN.join('\n'), 25, SHIFT)} ms a key, answers in ${answer} ms`);
      await page.slow(0);
      const got = await page.found(), want = [ABOVE, TEN.join('\n'), BELOW];
      assert.deepEqual(got.page.slice(1).map((each) => tidy(each.text)), want);
      assert.deepEqual(got.saved.slice(1).map((each) => tidy(each.text)), want);
    });
  });

  test('ways a solution may handle a paste itself', { timeout: 200000 }, async (t) => {
    const page = await author(t), all = groupsOf({}).flatMap(([, list]) => list);
    const run = async (/** @type {string} */ name, /** @type {string} */ handler) => {
      const each = all.find((one) => one.name === name && one.place === 'middle');
      await page.fresh(each.blocks);
      await page.evaluate(`document.addEventListener('paste', (ev) => { if (!ev.isTrusted) return;
        ev.preventDefault(); ev.stopImmediatePropagation(); ${handler} }, true)`);
      const { said } = await each.act(page, () => {});
      return judge(each.want, { ...await page.found(), said }, each.rule);
    };
    await t.test('cleaned, and sent on as a paste of its own', async () => {
      const verdict = await run('L6', `const doc = new DOMParser().parseFromString(
          ev.clipboardData.getData('text/html'), 'text/html'), data = new DataTransfer();
        for (const el of doc.querySelectorAll('script, [style*="display:none"]')) el.remove();
        data.setData('text/html', doc.body.innerHTML);
        data.setData('text/plain', ev.clipboardData.getData('text/plain'));
        ev.target.dispatchEvent(new ClipboardEvent('paste',
          { clipboardData: data, bubbles: true, cancelable: true }));`);
      assert.deepEqual(verdict.why, []);
    });
    const note = (/** @type {string} */ words) => `const note = document.body.appendChild(document.createElement('p'));
      note.setAttribute('role', 'status'); note.textContent = ${JSON.stringify(words)};
      note.style.cssText = 'position:fixed;top:0;left:0'; setTimeout(() => note.remove(), 700);`;
    await t.test('turned away whole, in words of its own, on a note that goes again', async () => {
      const verdict = await run('L11', note('Only 100 paragraphs fit at once.'));
      assert.deepEqual([verdict.passed, verdict.refused], [true, true], JSON.stringify(verdict));
    });
    await t.test('turned away without a word, or with one that tells nothing, is refused', async () => {
      assert.equal((await run('L11', '')).passed, false);
      assert.equal((await run('L11', note('Sorry'))).passed, false);
    });
  });
});
