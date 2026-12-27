// A box that is open while something else happens (docs/TEXT-OWNER.md, rules 2, 3 and 6): a text on the canvas, the
// "Edit paragraph" form, or a field in the panel. Only the author closes it, and turning to something else applies it.
import { field } from './details.mjs';
import { CTRL, ONE, soon, TITLE, TWO } from './text-owner-author.mjs';
import { both } from './text-owner-saving.mjs';
import { VIEW } from './view-tools.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */
export const MORE = `${ONE} And more`, HEADING = '[data-slot=agility-block-inspector] [name=heading]';
const TARGET = '[data-slot=agility-block-inspector] [name=anchor]';
/** One kind of box: opens it on the first paragraph (the panel's on the title), and what the page is then.
 * @typedef {{ kind: string, open: (a: Author) => Promise<void>, before: string, after: string,
 *   page: (words: string) => string[] }} Box */
const paragraph = (/** @type {string} */ words) => [TITLE, words, TWO];
export const TEXT = /** @type {Box} */ ({ kind: 'a text', open: (a) => a.open('p1'), before: ONE, after: MORE,
  page: paragraph });
export const FORM = /** @type {Box} */ ({ ...TEXT, kind: 'the form', open: (a) => a.openForm('p1') });
export const PANEL = /** @type {Box} */ ({ kind: 'a panel field', before: TITLE, after: `${TITLE} And more`,
  page: (words) => [words, ONE, TWO], async open(a) {
    await a.choose('h1');
    await field(a, HEADING);
  } });

const unique = (/** @type {string[]} */ why) => [...new Set(why)];
/** Applies what is still open, and compares with what the author wrote. @param {Author} a @param {string[]} want
 * @param {string[]} why */
export async function settle(a, want, why) {
  await a.applyForm();
  if (await a.evaluate(`!!document.activeElement.closest('.inspector')`)) await a.press('Tab');
  const end = await a.ends(want);
  return { ...end, why: unique([...why, ...end.why]) };
}
/** Writes, lets something happen, and writes on without touching anything. @param {Author} a @param {Box} box
 * @param {() => Promise<unknown>} happens */
export async function through(a, box, happens) {
  await box.open(a);
  // The caret stands inside the last word meanwhile: a box that was closed and opened again has it somewhere else.
  await a.type(' And mre');
  await a.press('ArrowLeft');
  await a.press('ArrowLeft');
  const why = [], also = await happens();
  await a.type('o');
  if (!await a.holds(box.after)) why.push('letters are lost');
  if (Array.isArray(also)) why.push(...also);
  return why;
}

/** The window gets narrower, or wider, while the box is open.
 * @param {Box} box @param {number} from @param {number} to @returns {Case[]} */
const resized = (box, from, to) => both(`the window goes from ${from} to ${to} with ${box.kind} open`, async (a) => {
  const old = await a.view(), why = await through(a, box, async () => {
    await a.resize(to);
    await a.react(700);
    return await a.view() === old ? [] : ['the layout does not wait'];
  });
  return settle(a, box.page(box.after), why);
}, { width: from });

/** @type {Case[]} */
const SIZE = [
  ...resized(TEXT, 1440, 700), ...resized(FORM, 1440, 700), ...resized(TEXT, 390, 800),
  { ...resized(PANEL, 1440, 700)[0] },
  ...both('the canvas is drawn again with the form open', async (a) => {
    const why = await through(a, FORM, async () => {
      await a.evaluate(`document.querySelector('bp-agility').refreshValues()`);
      await a.react(200);
    });
    return settle(a, paragraph(MORE), why);
  }),
  ...both('the layout follows the window once the text is closed', async (a) => {
    await a.open('p1');
    await a.type(' And more');
    await a.resize(700);
    await a.react(500);
    if (await a.writing()) await a.press('Escape');
    await a.rest();
    const why = await soon(async () => await a.view() === 'compact') ? [] : ['the layout never follows'];
    return settle(a, paragraph(MORE), why);
  }),
];

/** Presses a view with the mouse. A save that the press starts waits, so what it moves on the page has moved before the
 * button is let go, and hasn't moved back. @param {Author} a @param {string} find */
async function choose(a, find) {
  a.server.hold();
  await a.evaluate(`addEventListener('click', ({ target }) => { window.hit = target.outerHTML.slice(0, 160); }, true)`);
  await a.pressOn(`document.querySelector('${find}')`);
  await a.react(700);
  a.server.answer();
  await a.react();
  return a.evaluate('window.hit ?? "no click"');
}
/** The same in View's menu, which the author opens first. That alone turns to something else than the box.
 * @param {Author} a @param {string} find */
async function chooseInView(a, find) {
  await choose(a, VIEW);
  const open = `document.querySelector('${VIEW}').getAttribute('aria-expanded') === 'true'`;
  if (!await soon(() => a.evaluate(open))) return 'View does not open';
  await a.react();
  return choose(a, find);
}
const COMPACT = '[data-slot=agility-bar] ui-segmented-control-item[value=compact]';

/** The author turns to something else: the box is applied as one step first.
 * @param {string} name @param {Box[]} kinds
 * @param {(a: Author, box: Box) => Promise<{ why: string[], hit?: string }>} turn `hit`: what the press landed on
 * @returns {Case[]} */
const turned = (name, kinds, turn) => kinds.flatMap((box) => {
  const cases = both(`${name} with ${box.kind} open`, async (a) => {
    await box.open(a);
    await a.type(' And more');
    const { why: wrong, hit } = await turn(a, box);
    await a.react();
    if (!await soon(() => a.holds(box.after))) wrong.push('letters are lost');
    // What is left of it is the author's to find again: the case doesn't look for a way.
    if ((await a.seen()).form !== null) return { why: [...wrong, 'the form is not applied'], hit };
    return { ...await settle(a, box.page(box.after), wrong), hit };
  });
  return box === PANEL ? cases.slice(0, 1) : cases;
});

/** @type {Case[]} */
const TURNED = [
  ...turned('Compact is pressed', [TEXT, FORM, PANEL], async (a) => {
    const hit = await choose(a, COMPACT);
    return { why: await soon(async () => await a.view() === 'compact') ? [] : ['the view does not change'], hit };
  }),
  ...turned('a width is pressed', [TEXT, FORM, PANEL], async (a) => {
    const hit = await chooseInView(a, '[data-slot=agility-viewport-bar] ui-segmented-control-item[value="430"]');
    return { why: await soon(async () => await a.view() === 'compact') ? [] : ['the view does not change'], hit };
  }),
  ...turned('the email preview is pressed', [TEXT, FORM, PANEL], async (a) => {
    const hit = await choose(a, '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]');
    const shown = await soon(() => a.evaluate(
      `document.querySelector('#mail-preview')?.getClientRects().length > 0`));
    return { why: shown ? [] : ['the view does not change'], hit };
  }).filter(({ at }) => at === 'page'),
  ...turned('Canvas text shows longer words', [TEXT, FORM, PANEL], async (a) => {
    await chooseInView(a, '[data-slot=agility-viewport-bar] [data-slot=select-trigger]');
    const option = `[...document.querySelectorAll('[role=option]')].find((at) => /40%/.test(at.textContent))`;
    if (!await soon(() => a.evaluate(`!!${option}`))) return { why: ['the list does not open'] };
    await a.pressOn(option);
    const shown = await soon(() => a.evaluate(
      `!document.querySelector('[data-slot=agility-canvas]').getClientRects().length`));
    return { why: shown ? [] : ['the view does not change'] };
  }),
  ...turned('another block is chosen', [TEXT, FORM, PANEL], async (a) => {
    await a.pressOn(a.block('p2'), 1, 5);
    return { why: [] };
  }),
  ...both('Compact is pressed with an empty form', async (a) => {
    await a.openForm('p1');
    await a.press('a', CTRL);
    await a.press('Delete');
    if ((await a.seen()).form !== '') throw new Error('the form is not emptied');
    const before = await a.there(), old = await a.view();
    await choose(a, COMPACT);
    const said = (await a.told()).filter((/** @type {string} */ line) => !before.includes(line));
    const why = await a.view() === old ? [] : ['the view changes anyway'];
    if ((await a.seen()).form === null) why.push('the form is closed');
    if (!said.length) why.push('nothing says why');
    return { why, said };
  }),
  ...both('Escape in the form puts its words in the page', async (a) => {
    await a.openForm('p1');
    await a.type(' And more');
    await a.press('Escape');
    await a.react(200);
    return a.ends(paragraph(MORE));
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
  a.server.hold();
  await a.pressOn(a.button('Undo'));
  await a.react();
  a.server.answer();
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
    await field(a, TARGET);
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
    await field(a, TARGET);
    await a.type('opening hours');
    await a.choose('p2');
    await a.rest();
    const why = await a.warns() ? [] : ['leaving does not ask'];
    await a.press('z', CTRL);
    await a.rest();
    if ((await a.words())[0] !== TITLE) why.push('Undo takes something else');
    await a.choose('h1');
    if (await a.holds('opening hours')) why.push('old words come back');
    const end = await a.ends([TITLE, ONE, TWO]);
    return { ...end, why: unique([...why, ...end.why]) };
  } },
  ...both('a letter is being composed in the form, and Escape gives it up', async (a) => {
    await a.openForm('p1');
    await a.type(' And more');
    await a.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
    await a.react(150);
    await a.press('Escape');
    await a.react(200);
    const form = (await a.seen()).form, why = form?.startsWith(MORE) ? [] : ['the form is closed'];
    return { why, form };
  }),
];

export const BOXES = [...SIZE, ...TURNED, ...UNDONE, ...KEPT];
