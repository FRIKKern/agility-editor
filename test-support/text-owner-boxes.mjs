// A box that is open while something else happens (docs/TEXT-OWNER.md, rules 2, 3 and 6): a text on the canvas, the
// "Edit paragraph" form, or a field in the panel. Only the author closes it, and turning to something else applies it.
import { setTimeout as sleep } from 'node:timers/promises';
import { ALT, CTRL, ONE, TITLE, TWO } from './text-owner-author.mjs';
import { both } from './text-owner-saving.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */
const MORE = `${ONE} And more`, HEADING = '[data-slot=agility-block-inspector] [name=heading]';
const TARGET = '[data-slot=agility-block-inspector] [name=anchor]';
/** One kind of box: opens it on the first paragraph (the panel's on the title), and what the page is then.
 * @typedef {{ kind: string, open: (a: Author) => Promise<void>, before: string, after: string,
 *   page: (words: string) => string[] }} Box */
const paragraph = (/** @type {string} */ words) => [TITLE, words, TWO];
const TEXT = /** @type {Box} */ ({ kind: 'a text', open: (a) => a.open('p1'), before: ONE, after: MORE,
  page: paragraph });
const FORM = /** @type {Box} */ ({ ...TEXT, kind: 'the form', open: (a) => a.openForm('p1') });
const PANEL = /** @type {Box} */ ({ kind: 'a panel field', before: TITLE, after: `${TITLE} And more`,
  page: (words) => [words, ONE, TWO], async open(a) {
    await a.pressOn(a.block('h1'), 1, 5);
    await a.field(HEADING);
  } });

const unique = (/** @type {string[]} */ why) => [...new Set(why)];
/** Applies what is still open, and compares with what the author wrote. @param {Author} a @param {string[]} want
 * @param {string[]} why */
async function settle(a, want, why) {
  await a.applyForm();
  if (await a.evaluate(`!!document.activeElement.closest('.inspector')`)) await a.press('Tab');
  const end = await a.ends(want);
  return { ...end, why: unique([...why, ...end.why]) };
}
/** Writes, lets something happen, and writes on without touching anything. @param {Author} a @param {Box} box
 * @param {() => Promise<unknown>} happens */
async function through(a, box, happens) {
  await box.open(a);
  await a.type(' And mo');
  const why = [], also = await happens();
  await a.type('re');
  if (!await a.holds(box.after)) why.push('letters are lost');
  if (Array.isArray(also)) why.push(...also);
  return why;
}

/** The window gets narrower, or wider, while the box is open.
 * @param {Box} box @param {number} from @param {number} to @returns {Case[]} */
const resized = (box, from, to) => both(`the window goes from ${from} to ${to} with ${box.kind} open`, async (a) => {
  const old = await a.view(), why = await through(a, box, async () => {
    await a.resize(to);
    await sleep(700);
    return await a.view() === old ? [] : ['the layout does not wait'];
  });
  return settle(a, box.page(box.after), why);
}, { width: from });

/** @type {Case[]} */
const SIZE = [
  ...resized(TEXT, 1440, 700), ...resized(FORM, 1440, 700), ...resized(TEXT, 390, 800),
  { ...resized(PANEL, 1440, 700)[0] },
  ...both('the layout follows the window once the text is closed', async (a) => {
    await a.open('p1');
    await a.type(' And more');
    await a.resize(700);
    await sleep(500);
    if (await a.writing()) await a.press('Escape');
    await a.rest();
    const why = await a.view() === 'compact' ? [] : ['the layout never follows'];
    return settle(a, paragraph(MORE), why);
  }),
];

/** @param {Author} a */
async function compact(a) {
  await a.evaluate(`addEventListener('click', ({ target }) => { window.hit = target.outerHTML.slice(0, 160); }, true)`);
  await a.pressOn(`document.querySelector('[data-slot=agility-bar] ui-segmented-control-item[value=compact]')`);
}

/** What the last press landed on, for the log. @type {string[]} */
const hits = [];
/** The author turns to something else: the box is applied as one step first.
 * @param {string} name @param {Box[]} kinds @param {(a: Author, box: Box) => Promise<unknown>} turn
 * @returns {Case[]} */
const turned = (name, kinds, turn) => kinds.flatMap((box) => {
  const cases = both(`${name} with ${box.kind} open`, async (a) => {
    await box.open(a);
    await a.type(' And more');
    const found = await turn(a, box), wrong = Array.isArray(found) ? found : [];
    await sleep(500);
    if (!await a.holds(box.after)) wrong.push('letters are lost');
    if ((await a.seen()).form !== null) wrong.push('the form is not applied');
    return { ...await settle(a, box.page(box.after), wrong), hit: hits.pop() };
  });
  return box === PANEL ? cases.slice(0, 1) : cases;
});

/** @type {Case[]} */
const TURNED = [
  ...turned('Compact is pressed', [TEXT, FORM, PANEL], async (a) => {
    await compact(a);
    await sleep(500);
    if (await a.view() === 'compact') return [];
    hits.push(await a.evaluate('window.hit ?? "no click"'));
    return ['the view does not change'];
  }),
  ...turned('another block is chosen', [TEXT, FORM, PANEL], (a) => a.pressOn(a.block('p2'), 1, 5)),
  ...both('Compact is pressed with an empty form', async (a) => {
    await a.openForm('p1');
    await a.press('a', CTRL);
    await a.press('Delete');
    const before = await a.linesSeen(), old = await a.view();
    await compact(a);
    await sleep(500);
    const said = (await a.linesSeen()).filter((/** @type {string} */ line) => !before.includes(line)
      && line.split(/\s+/).length > 2);
    const why = await a.view() === old ? [] : ['the view changes anyway'];
    if ((await a.seen()).form === null) why.push('the form is closed');
    if (!said.length) why.push('nothing says why');
    return { why, said };
  }),
  ...both('Escape in the form throws its words away', async (a) => {
    await a.openForm('p1');
    await a.type(' And more');
    await a.press('Escape');
    await sleep(200);
    return a.ends(paragraph(ONE));
  }),
];

/** Undo in the bar with changed words in a box: they become one step, and that step is taken back. */
const UNDONE = [TEXT, FORM, PANEL].flatMap((box) => both(`Undo in the bar with ${box.kind} open`, async (a) => {
  await a.open('p2');
  await a.type(' Earlier.');
  await a.press('Escape');
  await a.rest();
  await box.open(a);
  await a.type(' And more');
  await a.pressOn(a.button('Undo'));
  await a.rest();
  const p2 = `${TWO} Earlier.`, page = (/** @type {string} */ words) => box.page(words).map((each) =>
    each === TWO ? p2 : each), why = [], undone = await a.words();
  if (JSON.stringify(undone) !== JSON.stringify(page(box.before))) why.push('Undo takes something else');
  await a.pressOn(a.button('Redo'));
  await a.rest();
  if (!(await a.words()).includes(box.after)) why.push('Redo does not bring the words back');
  const end = await settle(a, page(box.after), why);
  return { ...end, undone };
}).slice(0, box === PANEL ? 1 : 2));

/** @type {Case[]} */
const KEPT = [
  { name: 'Undo in the bar with words in a panel field that can’t be applied', at: 'page', async run(a) {
    await PANEL.open(a);
    await a.type(' two');
    await a.press('Tab');
    await a.rest();
    await a.field(TARGET);
    await a.type('opening hours');
    await a.pressOn(a.button('Undo'));
    await a.rest();
    const why = [], page = await a.words();
    if (page[0] !== `${TITLE} two`) why.push('Undo goes on without the words');
    if (!await a.holds('opening hours')) why.push('letters are lost');
    if (!await a.warns()) why.push('leaving does not ask');
    return { why, page };
  } },
  { name: 'words kept for a block that Undo changes', at: 'page', async run(a) {
    await PANEL.open(a);
    await a.type(' two');
    await a.press('Tab');
    await a.rest();
    await a.field(TARGET);
    await a.type('opening hours');
    await a.pressOn(a.block('p2'), 1, 5);
    await a.rest();
    const why = await a.warns() ? [] : ['leaving does not ask'];
    await a.press('z', CTRL);
    await a.rest();
    if ((await a.words())[0] !== TITLE) why.push('Undo takes something else');
    await a.pressOn(a.block('h1'), 1, 5);
    if (await a.holds('opening hours')) why.push('old words come back');
    const end = await a.ends([TITLE, ONE, TWO]);
    return { ...end, why: unique([...why, ...end.why]) };
  } },
  ...both('a letter is being composed in the form, and Escape gives it up', async (a) => {
    await a.openForm('p1');
    await a.type(' And more');
    await a.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await sleep(150);
    await a.press('Escape');
    await sleep(200);
    const form = (await a.seen()).form, why = form?.startsWith(MORE) ? [] : ['the form is closed'];
    return { why, form };
  }),
];

/** An answer comes while a box is open, and the author writes on. */
const ANSWERED = [
  ...[FORM, PANEL].flatMap((box) => both(`a save is answered while ${box.kind} is open`, async (a) => {
    await a.open('p2');
    a.server.answer({ after: 2500 });
    await a.type(' Earlier.');
    await a.press('Escape');
    const why = await through(a, box, () => sleep(3000));
    return settle(a, box.page(box.after).map((each) => each === TWO ? `${TWO} Earlier.` : each), why);
  }).slice(0, box === PANEL ? 1 : 2)),
  ...[TEXT, FORM, PANEL].map((box) => /** @type {Case} */ ({ at: 'page',
    name: `someone else’s version is told of while ${box.kind} is open`, async run(a) {
      await a.server.elsewhere((section) => { section.blocks[2].text = 'From someone else.'; });
      a.server.answer({ after: 2500 });
      await a.open('p2');
      await a.type(' Earlier.');
      await a.press('Escape');
      const why = await through(a, box, () => sleep(3000));
      if (box === FORM) await a.applyForm();
      return { why, page: await a.words(), said: await a.said() };
    } })),
  /** @type {Case} */ ({ name: 'a field gets another title while a text is open', at: 'page',
    start: { fields: [{ name: 'summary', title: 'Summary', type: 'string' }] }, async run(a) {
      await a.open('p1');
      a.server.answer({ after: 1500, change: (draft) => { draft.fields[0].title = 'Short text'; } });
      await a.type('\nOil\nWi');
      await sleep(2200);
      const why = await a.writing() ? [] : ['the text is closed'];
      await a.type('ck');
      return settle(a, [TITLE, ONE, 'Oil', 'Wick', TWO], why);
    } }),
  ...[FORM, PANEL].map((box) => /** @type {Case} */ ({ at: 'page',
    name: `an agent changes another paragraph while ${box.kind} is open`,
    start: { agent: { name: 'helper', token: 'test-only' } }, async run(a) {
      const why = await through(a, box, async () => {
        await a.server.agent('p2', 'From the agent.');
        await sleep(1200);
      });
      if (box === FORM) await a.applyForm();
      return { why, page: await a.words(), said: await a.said() };
    } })),
];

/** A move by key that is still shown when a save is answered, or the next one starts. */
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
export const BOXES = [...SIZE, ...TURNED, ...UNDONE, ...KEPT, ...ANSWERED];
