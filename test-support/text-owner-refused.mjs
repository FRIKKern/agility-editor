// A word that the server refuses because of a rule stays where it was written, however often the page is drawn anew,
// and goes on being said to be not saved. When it is corrected, only that word is changed in what is stored
// (docs/TEXT-OWNER.md, rules 1, 5 and 7).
import { isDeepStrictEqual } from 'node:util';
import { START_IMAGE } from '../scripts/lib/start-page.mjs';
import { OPEN_DETAILS } from './details.mjs';
import { ONE, TITLE, TWO } from './text-owner-author.mjs';
import { must, soon } from './text-owner-order.mjs';
import { both, failure } from './text-owner-saving.mjs';
import { NOT_SAVED } from './text-owner-words.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
const text = (/** @type {string} */ id, /** @type {string} */ words) => ({ id, type: 'paragraph', text: words });
const CAPTION = 'The lamp at night', ITEM = 'A box of matches', FILLED = 'Oil lasts a week.';
/** A page with words in every kind of place. */
const START = {
  blocks: [{ id: 'h1', type: 'heading', level: 1, heading: TITLE }, text('p1', ONE), text('p2', TWO),
    { id: 'img', type: 'image', src: START_IMAGE, alt: 'A dark shape', caption: CAPTION },
    { id: 'list', type: 'list', items: ['A lamp', ITEM] },
    { id: 'p3', type: 'paragraph', binding: { field: 'summary' } },
    { id: 'cols', type: 'columns', columns: [{ blocks: [text('c1', 'In the first column.')] },
      { blocks: [text('c2', 'In the second column.')] }] },
    { id: 'tabs', type: 'tabs', tabs: [{ label: 'Oil', blocks: [text('t1', 'Under the first tab.')] }] },
    { id: 'table', type: 'table', head: ['Lamp', 'Oil'], rows: [['Big', 'A litre'], ['Small', 'A cup']] }],
  fields: [{ name: 'summary', title: 'Summary', type: 'string' }], values: { summary: FILLED },
};
const LAYOUT = `document.querySelector('[data-slot=agility-place-toggle] [data-slot=button]')`;
const ITEMS = '[data-slot=agility-block-inspector] [name=list-item]';
const APPLY = `document.querySelector('[data-slot=agility-block-inspector] ui-button[aria-label=Apply] '
  + '[data-slot=button]')`;

/** One place for words: how the author gets there, how the words are finished, and where they are stored.
 * @typedef {{ name: string, id: string, words: string, open: (a: Author) => Promise<unknown>,
 *   done: (a: Author) => Promise<unknown>, put: (page: any, words: string) => void }} Place */
const found = (/** @type {any} */ page, /** @type {string} */ id) =>
  page.section.blocks.find((/** @type {any} */ block) => block.id === id);
/** @type {Place[]} */
const PLACES = [
  { name: 'a paragraph', id: 'p1', words: ONE, open: (a) => a.open('p1'), done: (a) => a.press('Escape'),
    put: (page, words) => { found(page, 'p1').text = words; } },
  { name: 'a caption', id: 'img', words: CAPTION, async open(a) {
    await a.pressOn(`document.querySelector('[data-block-id=img] figcaption')`, 2, 5);
    must(await a.opens(), 'the caption does not open');
    await a.press('End');
  }, done: (a) => a.press('Enter'), put: (page, words) => { found(page, 'img').caption = words; } },
  { name: 'a value from a field', id: 'p3', words: FILLED, open: (a) => a.openForm('p3'), done: (a) => a.applyForm(),
    put: (page, words) => { page.values.summary = words; } },
  { name: 'a list item', id: 'list', words: ITEM, async open(a) {
    await a.pressOn(`document.querySelector('[data-block-id=list] li')`);
    must(await soon(() => a.evaluate(`document.querySelectorAll('${ITEMS}').length === 2`)), 'the panel has no items');
    await a.evaluate(OPEN_DETAILS);
    await a.evaluate(`document.querySelectorAll('${ITEMS}')[1].focus()`);
    await a.press('End');
  }, async done(a) {
    await a.press('Tab');
    await a.react();
    if (await a.evaluate(`!${APPLY}.hasAttribute('data-disabled')`)) await a.pressOn(APPLY);
  }, put: (page, words) => { found(page, 'list').items[1] = words; } },
];

/** What draws the page anew, and sends nothing. @type {[string, (a: Author) => Promise<unknown>][]} */
const DRAWN = [
  ['another block is chosen', (a) => a.pressOn(a.block('h1'), 1, 5)],
  ['another width', (a) => a.pressOn(
    `document.querySelector('[data-slot=agility-bar] ui-segmented-control-item[value=compact]')`)],
  ['Wide again', (a) => a.pressOn(
    `document.querySelector('[data-slot=agility-bar] ui-segmented-control-item[value=wide]')`)],
  ['a panel is opened and closed', async (a) => {
    await a.pressOn(LAYOUT);
    await a.react();
    await a.pressOn(LAYOUT);
  }],
  ['a narrower window', (a) => a.resize(800)],
  ['a wider window', (a) => a.resize(1440)],
];

/** Agility draws the words in columns, tabs and a table, and nobody can write in them. When that comes, they need a
 * place in the list above. @param {Author} a */
async function closed(a) {
  for (const id of ['cols', 'tabs', 'table']) {
    await a.pressOn(`document.querySelector('[data-block-id=${id}]')`, 2);
    await a.press('Enter');
    await a.react();
    const fields = await a.evaluate(`[...document.querySelectorAll('.inspector :is(input, textarea)')].filter((at) =>
      at.getClientRects().length && /column\\.|first tab|litre/.test(at.value)).length`);
    must(!await a.writing() && !fields, `the words in ${id} can be written in now, and have no case`);
  }
}

export const REFUSED = PLACES.flatMap((place) => both(`a word that is refused, in ${place.name}`, async (a) => {
  const shown = () => a.evaluate(`document.querySelector('[data-block-id=${place.id}]').innerText`);
  const before = await a.server.whole(), wrong = `${place.words} Mistke`, right = `${place.words} Mistake`;
  must((await shown()).includes(place.words), 'the words are not on the page');
  if (place.id === 'p1') await closed(a);
  a.server.answer({ how: 422 });
  await place.open(a);
  await a.type(' Mistke');
  await place.done(a);
  await a.rest();
  must(a.server.saves, 'no save was refused');
  const why = await failure(a, 422), sent = a.server.saves;
  if (!(await shown()).includes(wrong)) why.push('the word is gone at once');
  for (const [what, draw] of DRAWN) {
    await draw(a);
    await a.react(600);
    if (!(await shown()).includes(wrong)) why.push(`the word is gone: ${what}`);
    if (!NOT_SAVED.test(await a.hears())) why.push(`nobody says that it is not saved: ${what}`);
    if (!await a.warns()) why.push(`leaving does not ask: ${what}`);
  }
  must(a.server.saves === sent, 'a save was sent in between');
  if (!isDeepStrictEqual(await a.server.whole(), before)) why.push('the refused word is stored');
  a.server.answer();
  await place.open(a);
  await a.press('Backspace');
  await a.press('Backspace');
  await a.type('ake');
  await place.done(a);
  await a.rest();
  const want = structuredClone(before), stored = await a.server.whole();
  place.put(want, right);
  if (!(await shown()).includes(right)) why.push('the corrected word is not on the page');
  if (!isDeepStrictEqual(stored, want)) why.push('what is stored');
  if (!await a.saysSaved()) why.push('does not say that it is saved');
  if (await a.warns()) why.push('leaving asks with nothing to lose');
  await a.reload();
  if (!(await shown()).includes(right)) why.push('a reload');
  return { why: [...new Set(why)], ...why.length && { stored, want } };
}, START).slice(0, place.id === 'list' ? 1 : 2));
