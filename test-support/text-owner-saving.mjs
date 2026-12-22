// Writing on while a save is on its way, and Undo and the caret afterwards (docs/TEXT-OWNER.md, rules 1, 2, 6 and 7).
import { setTimeout as sleep } from 'node:timers/promises';
import { ALT, CTRL, ONE, REDO, Refused, TITLE, TWO } from './text-owner-author.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** What a case found wrong, each in the same few words every time, and what it saw.
 * @typedef {{ why: string[], [saw: string]: unknown }} Found */
/** @typedef {{ name: string, at: 'page' | 'app', start?: object, run: (a: Author) => Promise<Found> }} Case */
const FIVE = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam'], LATE = 1500;
/** What the page says of another version. */
export const ELSEWHERE = /newer version|somewhere else|elsewhere/i;
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
const lines = (/** @type {string[]} */ ...between) => [TITLE, ONE, ...between, TWO];

/** The same case on Agility's own page and in an app. @param {string} name @param {Case['run']} run
 * @param {object} [start] @returns {Case[]} */
export const both = (name, run, start) => /** @type {const} */ (['page', 'app']).map((at) =>
  ({ name, at, start, run }));

/** Opens the first paragraph, and starts a new one below it. @param {Author} a */
async function begin(a) {
  await a.open('p1');
  await a.press('Enter');
  await sleep(60);
}

/** Five short paragraphs, each ended before the last one is stored, and then more in the last.
 * @param {string} name @param {import('./text-owner-servers.mjs').Answer} answer */
const writesOn = (name, answer) => both(`writing on, ${name}`, async (a) => {
  const { after = 0, how = '' } = answer, stays = how === 'never' || how === 409;
  await begin(a);
  if (how === 409) await a.server.elsewhere((section) => { section.blocks[0].heading = 'Someone else’s title'; });
  a.server.answer(how === 409 ? { after } : answer);
  await a.listen();
  await a.type(FIVE.join('\n'));
  // The answers come while the last paragraph is still open, one for each save.
  await sleep(after * 3 + 900);
  await a.type(' and more');
  const page = await a.words(), want = lines(...FIVE.slice(0, -1), 'Jam and more'), why = [];
  if (!same(page, want)) why.push('letters are lost');
  if (!await a.writing()) why.push('the text is closed');
  why.push(...await a.honest({ box: true }));
  const { why: early, heard } = await a.falseWords(), saving = /Saving…/;
  why.push(...early);
  if (after && !heard.some((line) => saving.test(line))) why.push('never says that it saves');
  if (how === 'never' && !saving.test(await a.said())) why.push('gives up saying that it saves');
  if (!stays) {
    const end = await a.ends(want);
    return { ...end, why: [...new Set([...why, ...end.why])], written: page, heard };
  }
  if (await a.writing()) await a.press('Escape');
  await sleep(after + 1200);
  const now = await a.words(), stored = await a.stored();
  if (!same(now, want)) why.push('the page');
  if (stored[0] !== (how === 409 ? 'Someone else’s title' : TITLE) || stored.length !== 3) why.push('what is stored');
  why.push(...await a.honest({ sent: how === 'never' }));
  if (how === 409 && !ELSEWHERE.test(await a.said())) why.push('the author is not told');
  return { why: [...new Set(why)], page: now, stored, heard };
});

/** One paragraph is written and its save has no answer yet. @param {Author} a */
async function oneSaving(a, words = 'Oil', answer = /** @type {import('./text-owner-servers.mjs').Answer} */ (
  { after: LATE })) {
  await begin(a);
  const from = a.server.saves;
  a.server.answer(answer);
  await a.type(words);
  await a.press('Escape');
  await a.sent(from);
  await sleep(120);
}

/** @type {Case[]} */
const UNDO = [
  ...both('Undo during a save takes the last step at once', async (a) => {
    await oneSaving(a);
    await a.press('z', CTRL);
    await sleep(250);
    const at = await a.words(), end = await a.ends(lines());
    return { ...end, why: [...same(at, lines()) ? [] : ['Undo waits for the answer'], ...end.why], at };
  }),
  ...both('Undo in the bar can be pressed during a save', async (a) => {
    await oneSaving(a);
    const off = await a.evaluate(`${a.button('Undo')}.hasAttribute('data-disabled')`);
    if (off) return { why: ['Undo in the bar is off'] };
    await a.pressOn(a.button('Undo'));
    return a.ends(lines());
  }),
  ...both('Undo during a save, then words in another paragraph', async (a) => {
    await oneSaving(a);
    await a.press('z', CTRL);
    await a.open('p2');
    await a.type(' More of it.');
    await a.press('Escape');
    return a.ends([TITLE, ONE, `${TWO} More of it.`]);
  }),
  ...both('Undo during a save, then words in an open text when the answer comes', async (a) => {
    await oneSaving(a);
    await a.press('z', CTRL);
    await a.open('p1');
    await a.type(' First');
    await sleep(LATE * 2);
    await a.type(' and last.');
    return a.ends([TITLE, `${ONE} First and last.`, TWO]);
  }),
  ...both('a move by key during a save, then words in the same paragraph', async (a) => {
    await a.open('p1');
    a.server.answer({ after: LATE });
    await a.type(' First');
    await a.press('Escape');
    await a.sent();
    await a.press('ArrowDown', ALT);
    await a.press('Enter');
    await sleep(200);
    if (!await a.writing()) throw new Refused('the text of p1 does not open');
    await a.press('End');
    await a.type(' and');
    await sleep(LATE * 2);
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
    a.server.answer({ after: LATE });
    await a.type(FIVE.join('\n'));
    await a.press('Escape');
    a.server.answer();
    await a.rest(LATE + 400);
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
    await oneSaving(a, 'Oil', { how: 500 });
    await a.rest(600);
    a.server.answer();
    await a.press('z', CTRL);
    return a.ends(lines());
  }),
  { name: 'Undo after a reload, for words written during saves', at: 'page', async run(a) {
    await begin(a);
    a.server.answer({ after: LATE });
    await a.type('Oil\nWick');
    await a.press('Escape');
    a.server.answer();
    await a.rest(LATE + 400);
    await a.reload();
    await a.pressOn(a.block('p2'));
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
    await a.press('Enter');
    await sleep(250);
    if (!await a.writing()) throw new Refused('the new paragraph does not open');
    await a.press('End');
    await a.type(' lamp');
    await sleep(LATE * 2);
    await a.type(' lit');
    return a.ends(lines('Oil lamp lit'));
  }),
  ...both('Enter in the middle, and writing on in the second half while it is saved', async (a) => {
    await a.open('p1');
    a.server.answer({ after: LATE });
    for (let i = 0; i < 'stands here.'.length; i++) await a.press('ArrowLeft');
    await a.type('\nand ');
    await sleep(LATE * 2);
    await a.type('still ');
    return a.ends([TITLE, 'The lamp', 'and still stands here.', TWO]);
  }),
  ...both('Home during a save, and words in front', async (a) => {
    await begin(a);
    a.server.answer({ after: LATE });
    await a.type('Oil\nWick\nworld');
    await a.sent();
    await a.press('Home');
    await a.type('Big ');
    return a.ends(lines('Oil', 'Wick', 'Big world'));
  }),
  ...both('Enter twice and Escape during a save leave nothing behind', async (a) => {
    await begin(a);
    a.server.answer({ after: LATE });
    await a.type('Oil\nWick\n');
    await a.sent();
    await a.press('Escape');
    return a.ends(lines('Oil', 'Wick'));
  }),
  ...both('everything in the box selected when the save fails', async (a) => {
    await begin(a);
    a.server.answer({ after: 600, how: 500 });
    await a.type('Oil\nWick\nTea');
    await a.press('a', CTRL);
    await sleep(2500);
    // What is selected goes when the author writes on.
    await a.type('New');
    return a.ends(lines('Oil', 'Wick', 'New'));
  }),
  ...both('a letter is being composed when the answer comes', async (a) => {
    await begin(a);
    a.server.answer({ after: LATE });
    await a.type('Oil\nTea ');
    const compose = (/** @type {string} */ text) => a.send('Input.imeSetComposition',
      { text, selectionStart: text.length, selectionEnd: text.length });
    await compose('に');
    await sleep(200);
    await compose('にほ');
    await sleep(LATE * 2);
    await compose('にほん');
    await a.send('Input.insertText', { text: '日本' });
    await a.type(' too');
    return a.ends(lines('Oil', 'Tea 日本 too'));
  }),
  ...both('the host locks the page in the middle of a save, with a text open', async (a) => {
    await oneSaving(a);
    await a.open('p2');
    await a.type(' done.');
    await a.press('Escape');
    await a.open('p1');
    await a.type(' More');
    await a.evaluate(`document.querySelector('bp-agility').readOnly = true`);
    await sleep(LATE * 2 + 400);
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
    a.server.answer({ after: LATE });
    await a.type('Oil\nWick\nTea');
    await a.open('p2');
    await a.type(' More');
    await sleep(LATE * 2);
    await a.type(' of it.');
    return a.ends([TITLE, ONE, 'Oil', 'Wick', 'Tea', `${TWO} More of it.`]);
  }),
];

export const SAVING = [
  ...writesOn('an answer at once', {}), ...writesOn('answers after 300 ms', { after: 300 }),
  ...writesOn('answers after 1500 ms', { after: 1500 }),
  ...writesOn('saves that fail with 500', { after: 300, how: 500 }),
  ...writesOn('saves that are refused with 422', { after: 300, how: 422 }),
  ...writesOn('someone else’s version', { after: 300, how: 409 }),
  ...writesOn('a connection that breaks', { after: 300, how: 'lost' }),
  ...writesOn('no answer at all', { how: 'never' }),
  ...writesOn('answers after 300 ms, in a narrow window', { after: 300 }).map((each) =>
    ({ ...each, start: { width: 390 } })),
  ...UNDO, ...NEW,
];
