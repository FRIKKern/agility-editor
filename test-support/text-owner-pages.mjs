// Undo that outlives a reload, and one page after another in the same tab (docs/TEXT-OWNER.md, rules 4 and 6): nothing
// of the old page may reach the new one.
import { field } from './details.mjs';
import { blocks, CTRL, ONE, sectionOf, soon, TITLE, TWO } from './text-owner-author.mjs';
import { must } from './text-owner-order.mjs';
import { ELSEWHERE } from './text-owner-words.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
const OTHER = ['Harbour notes', 'The harbour is quiet.', 'Boats leave at nine.'];
const other = () => sectionOf(blocks().map((block, i) => ({ ...block, [i ? 'text' : 'heading']: OTHER[i] })));
/** Two finished steps on the first page. @param {Author} a */
async function twoSteps(a) {
  for (const [id, words] of [['p1', ' First words.'], ['p2', ' Second words.']]) {
    await a.open(id);
    await a.type(words);
    await a.press('Escape');
    await a.rest();
  }
}
/** Undo by key, from the page's title, as often as it does anything. @param {Author} a */
async function undoAll(a) {
  await a.choose('h1');
  for (let i = 0; i < 4; i++) {
    await a.press('z', CTRL);
    await a.rest(500);
  }
}

/** Another page answers at the same address, as when the server starts over. @param {boolean} number the same revision
 * @returns {Case} */
const twoPages = (number) => ({ at: 'page',
  name: `Undo after a reload that opens another page, ${number ? 'at the same revision number' : 'at another number'}`,
  async run(a) {
    await twoSteps(a);
    await a.server.replace(other(), number ? 0 : 2);
    await a.reload();
    const opened = await a.words();
    await undoAll(a);
    const why = same(opened, OTHER) ? [] : ['the page'];
    if (!same(await a.words(), OTHER)) why.push('Undo writes the other page’s words');
    if (!same(await a.stored(), OTHER)) why.push('and they are stored');
    return { why, page: await a.words(), stored: await a.stored() };
  } });

/** Someone else has saved, and the author's own words are refused. @param {Author} a */
async function refused(a) {
  await a.server.elsewhere((section) => { section.blocks[2].text = 'From someone else.'; });
  await a.open('p1');
  await a.type(' Mine.');
  await a.press('Escape');
  await a.rest();
}
const load = async (/** @type {Author} */ a) => {
  await a.evaluate(`document.querySelector('#load-newer button').click()`);
  const asked = await soon(() => a.evaluate(`[...document.querySelectorAll('ui-dialog-content')].some((dialog) =>
    dialog.getClientRects().length > 0 && !!dialog.querySelector('ui-dialog-close[value=load]'))`));
  await a.react(200);
  if (asked) await a.evaluate(`document.querySelector('ui-dialog-close[value=load] button').click()`);
  return asked;
};
const NEWER = [TITLE, ONE, 'From someone else.'];

/** @type {Case[]} */
export const PAGES = [
  twoPages(true), twoPages(false),
  { name: 'Undo after a reload of the same page', at: 'page', async run(a) {
    await twoSteps(a);
    await a.reload();
    await a.choose('h1');
    await a.press('z', CTRL);
    return a.ends([TITLE, `${ONE} First words.`, TWO]);
  } },
  { name: 'a reload in the middle of Reset', at: 'page', async run(a) {
    await twoSteps(a);
    a.server.holdLoad();
    await a.reset();
    must(await soon(() => a.server.loadWaits), 'no Reset is on its way');
    await a.reload();
    const said = await a.evaluate(`document.querySelector('#reset-status').textContent`);
    const why = (/outside this tab/.test(said) || ELSEWHERE.test(said)) ? ['blames someone else'] : [];
    const before = await a.words();
    await undoAll(a);
    const old = (await a.words()).some((text) => /First words|Second words/.test(text));
    if (old) why.push('Undo reaches past the reset');
    return { why, said, before, page: await a.words() };
  } },
  { name: 'Undo takes back a Reset, all of it', at: 'page', async run(a) {
    await twoSteps(a);
    const mine = await a.words();
    await a.reset();
    await a.rest();
    const why = same(await a.words(), mine) ? ['Reset does nothing'] : [];
    await a.pressOn(a.button('Undo'));
    const end = await a.ends(mine);
    return { ...end, why: [...why, ...end.why] };
  } },
  { name: 'Undo after the newer version is loaded', at: 'page', async run(a) {
    await refused(a);
    const asked = await load(a), why = asked ? [] : ['Load does not ask'];
    await a.rest();
    await undoAll(a);
    if (!same(await a.words(), NEWER)) why.push('Undo reaches the old page');
    const end = await a.ends(NEWER);
    return { ...end, why: [...new Set([...why, ...end.why])] };
  } },
  { name: 'words waiting in a panel field when the newer version is loaded', at: 'page', async run(a) {
    await a.server.elsewhere((section) => { section.blocks[2].text = 'From someone else.'; });
    await a.open('p1');
    a.hold();
    await a.type(' Mine.');
    await a.press('Escape');
    await a.sent();
    await a.during(async () => {
      await a.choose('h1');
      await field(a, '[data-slot=agility-block-inspector] [name=heading]');
      await a.type(' waiting');
      await a.press('Tab');
    });
    await a.answered();
    a.server.answer();
    await load(a);
    await a.rest(1500);
    await a.choose('h1');
    const old = await a.evaluate(`[...document.querySelectorAll('.inspector input')].some((at) =>
      at.value.includes('waiting'))`);
    const end = await a.ends(NEWER);
    return { ...end, why: [...old ? ['old words come back'] : [], ...end.why] };
  } },
  { name: 'keys pressed while the newer version is on its way', at: 'page', async run(a) {
    await refused(a);
    a.server.holdLoad();
    await load(a);
    must(await soon(() => a.server.loadWaits), 'no newer version is on its way');
    await a.type('\nabc', 60);
    await a.react();
    must(a.server.loadWaits, 'the newer version came before the keys');
    a.server.letLoadGo();
    await a.rest();
    return a.ends(NEWER);
  } },
  { name: 'words waiting in a panel field, and then Undo', at: 'page', async run(a) {
    await a.open('p1');
    a.hold();
    await a.type(' First.');
    await a.press('Escape');
    await a.sent();
    await a.during(async () => {
      await a.choose('h1');
      await field(a, '[data-slot=agility-block-inspector] [name=heading]');
      await a.type(' later');
      await a.press('Tab');
      await a.choose('h1');
      await a.press('z', CTRL);
    });
    return a.ends([TITLE, `${ONE} First.`, TWO]);
  } },
  { name: 'keys pressed after + Block during a save', at: 'page', async run(a) {
    await a.open('p1');
    a.hold();
    await a.type(' More.');
    await a.press('Escape');
    await a.sent();
    const add = `document.querySelector('ui-popover[data-slot=agility-block-popover] ui-popover-trigger button')`;
    const pick = `document.querySelector('li[data-template-id=paragraph] [data-slot=button]')`;
    const paragraph = async () => {
      await a.pressOn(add);
      must(await soon(() => a.evaluate(`${pick}?.checkVisibility()`)), 'no Paragraph to add');
      await a.pressOn(pick);
    };
    await a.during(async () => {
      await paragraph();
      await a.type('Fresh');
      await a.press('Escape');
    });
    a.server.answer();
    await a.rest(1800);
    const count = (await a.words()).length;
    await paragraph();
    await a.rest();
    const page = await a.words(), why = [];
    if (page[0] !== TITLE) why.push('the title changed');
    if (page.length !== count + 1) why.push('the block is not added');
    const want = [TITLE, `${ONE} More.`, 'Fresh', 'Write a paragraph.', TWO];
    if (!same(page, want)) why.push('the page');
    if (!same(await a.stored(), want)) why.push('what is stored');
    return { why, page };
  } },
];
