// What the author does while a save is on its way, besides writing on: Undo, a move, another paragraph, a letter that
// is being composed (docs/TEXT-OWNER.md, rules 1, 2, 6 and 7). The answer comes when the case says so.
import { setTimeout as sleep } from 'node:timers/promises';
import { AUTHOR_NEXT } from './own-tries.mjs';
import { ALT, CTRL, ONE, REDO, Refused, TITLE, TWO } from './text-owner-author.mjs';
import { must } from './text-owner-order.mjs';
import { begin, both, FIVE, lines, same } from './text-owner-saving.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */

/** One paragraph is written, and its save waits for its answer. @param {Author} a
 * @param {import('./text-owner-servers.mjs').Answer} [how] */
async function oneSaving(a, how) {
  await begin(a);
  a.hold(how);
  await a.type('Oil');
  await a.press('Escape');
  await a.sent();
}

/** @type {Case[]} */
const UNDO = [
  ...both('Undo during a save takes the last step at once', async (a) => {
    await oneSaving(a);
    const at = await a.during(async () => {
      await a.press('z', CTRL);
      await a.react();
      return a.words();
    }), end = await a.ends(lines());
    return { ...end, why: [...same(at, lines()) ? [] : ['Undo waits for the answer'], ...end.why], at };
  }),
  ...both('Undo in the bar can be pressed during a save', async (a) => {
    await oneSaving(a);
    const off = await a.during(async () => {
      if (await a.evaluate(`${a.button('Undo')}.hasAttribute('data-disabled')`)) return true;
      await a.pressOn(a.button('Undo'));
      return false;
    });
    return off ? { why: ['Undo in the bar is off'] } : a.ends(lines());
  }),
  ...both('Undo during a save, then words in another paragraph', async (a) => {
    await oneSaving(a);
    await a.during(async () => {
      await a.press('z', CTRL);
      await a.open('p2');
      await a.type(' More of it.');
      await a.press('Escape');
    });
    return a.ends([TITLE, ONE, `${TWO} More of it.`]);
  }),
  ...both('Undo during a save, then words in an open text when the answer comes', async (a) => {
    await oneSaving(a);
    await a.during(async () => {
      await a.press('z', CTRL);
      await a.open('p1');
      await a.type(' First');
    });
    await a.answered();
    // The page without the paragraph is sent next.
    await a.sent();
    await a.answered();
    await a.type(' and last.');
    return a.ends([TITLE, `${ONE} First and last.`, TWO]);
  }),
  ...both('a move by key during a save, then words in the same paragraph', async (a) => {
    await a.open('p1');
    a.hold();
    await a.type(' First');
    await a.press('Escape');
    await a.sent();
    await a.during(async () => {
      await a.press('ArrowDown', ALT);
      await a.press('Enter');
      if (!await a.opens()) throw new Refused('the text of p1 does not open');
      await a.press('End');
      await a.type(' and');
    });
    await a.answered();
    await a.type(' last.');
    a.server.answer();
    if (await a.writing()) await a.press('Escape');
    await a.rest();
    const page = await a.words(), stored = await a.stored(), want = `${ONE} First and last.`;
    const why = await a.honest();
    if (!page.includes(want)) why.push('letters are lost');
    if (!same(page, [TITLE, TWO, want])) why.push('the page');
    if (!same(stored, [TITLE, TWO, want])) why.push('what is stored');
    return { why, page, stored };
  }),
  ...both('one Undo and one Redo for each paragraph written during saves', async (a) => {
    await begin(a);
    a.hold();
    await a.type('Oil\n');
    await a.sent();
    await a.during(async () => {
      await a.type(FIVE.slice(1).join('\n'));
      await a.press('Escape');
    });
    a.server.answer();
    await a.rest();
    const steps = [], why = [];
    for (const [key, name] of /** @type {const} */ ([[CTRL, 'Undo'], [REDO, 'Redo']])) for (let i = 1; i <= 5; i++) {
      await a.press('z', key);
      await a.rest(300);
      const left = key === CTRL ? 5 - i : i, page = await a.words();
      steps.push(page.slice(2, -1).join(' '));
      if (!same(page, lines(...FIVE.slice(0, left)))) why.push(`${name} takes something else`);
    }
    const end = await a.ends(lines(...FIVE));
    return { ...end, why: [...new Set([...why, ...end.why])], steps };
  }),
  ...both('Undo after a save that failed', async (a) => {
    if (a.at === 'page') await a.evaluate(AUTHOR_NEXT);
    await oneSaving(a, { how: 500 });
    await a.answered();
    a.server.answer();
    await a.press('z', CTRL);
    return a.ends(lines());
  }),
  { name: 'Undo after a reload, for words written during saves', at: 'page', async run(a) {
    await begin(a);
    a.hold();
    await a.type('Oil\n');
    await a.sent();
    await a.during(async () => {
      await a.type('Wick');
      await a.press('Escape');
    });
    a.server.answer();
    await a.rest();
    await a.reload();
    await a.choose('p2');
    await a.press('z', CTRL);
    await a.rest(400);
    const page = await a.words(), end = await a.ends(lines('Oil'));
    return { ...end, page };
  } },
];

/** @type {Case[]} */
const NEW = [
  ...both('writing on in a new paragraph that is itself being saved', async (a) => {
    await oneSaving(a);
    await a.during(async () => {
      await a.press('Enter');
      if (!await a.opens()) throw new Refused('the new paragraph does not open');
      await a.press('End');
      await a.type(' lamp');
    });
    await a.answered();
    await a.type(' lit');
    return a.ends(lines('Oil lamp lit'));
  }),
  ...both('Enter in the middle, and writing on in the second half while it is saved', async (a) => {
    await a.open('p1');
    a.hold();
    for (let i = 0; i < 'stands here.'.length; i++) await a.press('ArrowLeft');
    await a.type('\n');
    await a.sent();
    await a.during(() => a.type('and '));
    await a.answered();
    await a.type('still ');
    return a.ends([TITLE, 'The lamp', 'and still stands here.', TWO]);
  }),
  ...both('Home during a save, and words in front', async (a) => {
    await begin(a);
    a.hold();
    await a.type('Oil\n');
    await a.sent();
    await a.during(async () => {
      await a.type('Wick\nworld');
      await a.press('Home');
      await a.type('Big ');
    });
    return a.ends(lines('Oil', 'Wick', 'Big world'));
  }),
  ...both('Enter twice and Escape during a save leave nothing behind', async (a) => {
    await begin(a);
    a.hold();
    await a.type('Oil\n');
    await a.sent();
    await a.during(async () => {
      await a.type('Wick\n');
      await a.press('Escape');
    });
    return a.ends(lines('Oil', 'Wick'));
  }),
  ...both('everything in the box selected when the save fails', async (a) => {
    if (a.at === 'page') await a.evaluate(AUTHOR_NEXT);
    await begin(a);
    a.hold({ how: 500 });
    await a.type('Oil\n');
    await a.sent();
    await a.during(async () => {
      await a.type('Wick\nTea');
      await a.press('a', CTRL);
    });
    await a.answered();
    a.server.answer();
    // What is selected goes when the author writes on.
    await a.type('New');
    return a.ends(lines('Oil', 'Wick', 'New'));
  }),
  ...both('a letter is being composed when the answer comes', async (a) => {
    await begin(a);
    a.hold();
    await a.type('Oil\n');
    await a.sent();
    const compose = (/** @type {string} */ text) => a.send('Input.imeSetComposition',
      { text, selectionStart: text.length, selectionEnd: text.length });
    await a.during(async () => {
      await a.type('Tea ');
      await compose('に');
      await sleep(200);
      await compose('にほ');
    });
    await a.answered();
    await compose('にほん');
    await a.send('Input.insertText', { text: '日本' });
    await a.type(' too');
    return a.ends(lines('Oil', 'Tea 日本 too'));
  }),
  ...both('the host locks the page in the middle of a save, with a text open', async (a) => {
    await oneSaving(a);
    await a.during(async () => {
      await a.open('p2');
      await a.type(' done.');
      await a.press('Escape');
      await a.open('p1');
      await a.type(' More');
      must(a.server.saves === 1, 'the finished step is sent before the lock');
      await a.evaluate(`document.querySelector('bp-agility').readOnly = true`);
    });
    await a.answered();
    a.server.answer();
    await a.rest();
    const why = await a.evaluate(`document.querySelector('bp-agility').readOnly`) ? [] : ['the save lifts the lock'];
    if (!(await a.words()).includes(`${ONE} More`)) why.push('letters are lost');
    if (!await a.warns()) why.push('leaving does not ask');
    const stored = await a.stored();
    if (stored.includes(`${ONE} More`)) why.push('a locked page is changed');
    if (!stored.includes('Oil') || !stored.includes(`${TWO} done.`))
      why.push('steps from before the lock are not sent');
    await a.evaluate(`document.querySelector('bp-agility').readOnly = false`);
    if (!await a.writing()) await a.open('p1');
    const end = await a.ends([TITLE, `${ONE} More`, 'Oil', `${TWO} done.`]);
    return { ...end, why: [...new Set([...why, ...end.why])] };
  }),
  ...both('another paragraph is chosen during a save', async (a) => {
    await begin(a);
    a.hold();
    await a.type('Oil\n');
    await a.sent();
    await a.during(async () => {
      await a.type('Wick\nTea');
      await a.open('p2');
      await a.type(' More');
    });
    await a.answered();
    await a.type(' of it.');
    return a.ends([TITLE, ONE, 'Oil', 'Wick', 'Tea', `${TWO} More of it.`]);
  }),
];

export const STEPS = [...UNDO, ...NEW];
