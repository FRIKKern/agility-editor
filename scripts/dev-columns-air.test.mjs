// The space round blocks that stand side by side, measured on the readers' page, in the editor and in the email. Beside
// each other: 32 px over the row and under it, 48 in the email. One below the other: at least 48 px over each column
// and after the last, and a picture right over its own heading, so nobody takes it for the text above. Numbers stand
// beside each other on a narrow page and in the email too. With AGILITY_EVIDENCE_DIR set it saves
// air-<page>-<surface>-<width>.png there, the email in its whole length.
import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn, pressMailToggle } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

const EDITOR = '[data-slot=agility-canvas]:not([hidden])';
const READY = "document.querySelector('bp-agility')?.readOnly === false";
const SRC = '/media/start-shape.png', TEXT = 'Rent one for an hour or a day. We open when the ice is gone.';
/** @typedef {{ id: string, type: string, wide: number[], compact: number[], [key: string]: unknown }} Block */

/** A page with a title, a picture, `columns` and a text after them. A column is its first and last track and its parts,
 * each a block and, when it isn't one, the rows it takes. @param {[number, number, [object, number?][]][]} columns */
function page(columns) {
  let low = 1, end = 3;
  const at = (/** @type {object} */ block, /** @type {number[]} */ wide) =>
    /** @type {Block} */ ({ ...block, wide, compact: [low, 1, ++low, 9] });
  const blocks = [at({ id: 'title', type: 'heading', level: 1, heading: 'A day by the river' }, [1, 5, 2, 21]),
    at({ id: 'photo', type: 'figure', src: SRC, alt: 'A shape' }, [2, 5, 3, 21])];
  const ids = columns.map(([left, right, parts], c) => {
    let row = 3;
    return parts.map(([part, rows = 1], i) => {
      blocks.push(at({ id: `c${c}-${i}`, ...part }, [row, left, row += rows, right]));
      end = Math.max(end, row);
      return `c${c}-${i}`;
    });
  });
  blocks.push(at({ id: 'after', type: 'paragraph', text: 'What comes after them.' }, [end, 5, end + 1, 21]));
  return { blocks, ids };
}
/** @param {string} heading @param {string} [src] @returns {[object, number?][]} */
const parts = (heading, src = SRC) => [[{ type: 'figure', caption: '', ...(src && { src, alt: 'A shape' }) }],
  [{ type: 'heading', level: 2, heading }], [{ type: 'paragraph', text: TEXT }]];
const number = (/** @type {string} */ title) =>
  /** @type {[object][]} */ ([[{ type: 'callout', tone: 'metric', title, text: 'plots' }]]);
const three = (/** @type {number[]} */ edges) => page([[edges[0], edges[1], parts('Rowing boats for the whole family')],
  [edges[1], edges[2], parts('Bikes', '')], [edges[2], edges[3], parts('Skis')]]);
const PAGES = {
  two: page([[5, 13, parts('Rowing boats for the whole family')], [13, 21, parts('Bikes')]]),
  // As Enter in the last column makes it: one text more there than in the other.
  longer: page([[5, 13, parts('Rowing boats')], [13, 21, [...parts('Bikes'), [{ type: 'paragraph', text: TEXT }]]]]),
  three: three([4, 10, 16, 22]),
  uneven: three([5, 9, 15, 21]),
  split: page([[5, 13, [...parts('Feature title').slice(1)]], [13, 21, [[{ type: 'figure', src: SRC, alt: 'A shape',
    caption: '' }, 3]]]]),
  turned: page([[5, 13, [[{ type: 'figure', src: SRC, alt: 'A shape', caption: '' }, 3]]],
    [13, 21, parts('Feature title').slice(1)]]),
  numbers: page([[4, 10, number('42')], [10, 16, number('3.1 t')], [16, 22, number('18')]]),
};
/** The widths each is read at, and whether its columns stand beside each other there; then in the email's two. */
const WIDTHS = {
  two: { 1440: true, 768: true, 390: false, desktop: true, mobile: false },
  longer: { 1440: true, 390: false, desktop: true, mobile: false },
  three: { 984: true, 983: false, 390: false, desktop: false, mobile: false },
  uneven: { 1280: true, 984: true, 768: false, desktop: false, mobile: false },
  split: { 1440: true, 768: true, 390: false, desktop: true, mobile: false },
  turned: { 768: true, 390: false, desktop: true, mobile: false },
  numbers: { 1440: true, 768: true, 390: false, desktop: true, mobile: false },
};

/** Each block's drawn part, top and bottom and left, by its id, and where its picture ends; none for one that shows
 * nothing. A figure with an empty caption ends 8 px below its picture on the Web.
 * @param {string} doc @param {string} root */
const BOXES = (doc, root) => `(async () => { const doc = await ${doc}; if (!doc) return null; await doc.fonts.ready;
  const images = [...doc.querySelectorAll('${root} img')];
  if (!images.every((one) => one.complete && one.naturalWidth)) return null;
  return Object.fromEntries([...doc.querySelectorAll('${root} :is([data-block-id], [data-block])')].flatMap((node) => {
    const at = node.dataset.blockId ? node : node.closest('[data-slot=agility-block]');
    const own = [...at.children].filter((one) => !one.matches('span, [data-resize]'));
    const boxes = own.map((one) => one.getBoundingClientRect()).filter((box) => box.height > 0);
    if (!boxes.length) return [];
    return [[node.dataset.blockId ?? node.dataset.block, { top: boxes[0].top, bottom: boxes.at(-1).bottom,
      left: boxes[0].left, picture: at.querySelector('img')?.getBoundingClientRect().bottom }]]; })); })()`;

test('columns have air round them, and a picture belongs to what stands under it', {
  timeout: 400000, skip: !findChrome(),
}, async (t) => {
  const { seed, view, open, evaluate, capture, choose, pick, send } = await lookTab(t, PAGES.two.blocks,
    process.env.AGILITY_EVIDENCE_DIR);
  /** @type {string[]} */ const wrong = [];
  /** @param {string} where @param {keyof typeof PAGES} name @param {any} box @param {boolean} beside
   * @param {boolean} mail */
  const judge = (where, name, box, beside, mail) => {
    const { blocks, ids } = PAGES[name], columns = ids.map((column) => column.filter((id) => box[id]));
    const order = blocks.map(({ id }) => id).filter((id) => box[id]), numbers = name === 'numbers';
    const round = (/** @type {number} */ n) => Math.round(n * 10) / 10;
    const over = (/** @type {string} */ id) => round(box[id].top - box[order[order.indexOf(id) - 1]].bottom);
    // Where a picture is wider than the text, as in every article, words start in from its edge: 88 px at 600 px.
    const lefts = columns.map(([first]) => box[first].left), apart = lefts.slice(1).map((left, i) => left - lefts[i]);
    const say = [beside ? 'beside each other' : 'below each other'];
    if (!apart.every((n) => beside ? n > 100 : Math.abs(n) <= 90)) wrong.push(`${where}: ${say}, ${lefts}`);
    if (beside) {
      const top = Math.min(...columns.map(([first]) => box[first].top));
      const above = round(top - box.photo.bottom);
      const under = round(box.after.top - Math.max(...columns.map((column) => box[column.at(-1) ?? ''].bottom)));
      say.push(`${above} over the row, ${under} under it`);
      const right = (/** @type {number} */ n) => mail ? n >= (numbers ? 31 : 47.5) : Math.abs(n - 32) <= 1;
      if (!right(above) || !right(under)) wrong.push(`${where}: ${say}`);
    } else {
      const all = [...columns.map(([first]) => over(first)), over('after')];
      const own = ids.filter(([first, second]) => box[first] && /-0$/.test(first) && second
        && blocks.find(({ id }) => id === first)?.type === 'figure')
        .map(([first, second]) => round(box[second].top - (box[first].picture ?? box[first].bottom)));
      say.push(`over each column and after the last ${all}`, `from a picture to its heading ${own}`);
      // A column that is only a picture stays by its words, and numbers get a row's space round them all.
      const near = name === 'split' || name === 'turned' ? all.splice(1, 1) : [];
      if (name === 'turned') near[0] = round(box['c1-0'].top - box['c0-0'].picture);
      const right = numbers ? all.every((n, i) => i % 3 ? mail || Math.abs(n - 16) <= 1 : n >= 31 && (mail || n <= 33))
        : all.every((n) => n >= 47.5) && own.every((n) => n > 4 && n <= 16.5) && near.every((n) => n > 4 && n <= 20.5);
      if (near.length) say.push(`between the picture and its words ${near}`);
      if (!right) wrong.push(`${where}: ${say}`);
    }
    t.diagnostic(`${where}: ${say.join('; ')}`);
  };
  for (const name of /** @type {(keyof typeof PAGES)[]} */ (Object.keys(PAGES))) {
    const { blocks } = PAGES[name];
    await seed(blocks);
    for (const [width, beside] of Object.entries(WIDTHS[name])) if (Number(width)) {
      await view(Number(width), 'light');
      await open('/live', `!!${query('[data-block="after"]')}`, 'light');
      const page = await until(() => evaluate(BOXES('document', '[data-section]')), Boolean);
      judge(`${name}, reader ${width}`, name, page, beside, false);
      await capture(`air-${name}-reader-${width}`, '[data-section]');
      await open('/', READY, 'light');
      const canvas = await until(() => evaluate(BOXES('document', EDITOR)), Boolean);
      const shown = await evaluate(`${query(EDITOR)}.dataset.frame`);
      equal(shown, beside ? 'wide' : 'compact', `${name}: the editor at ${width}`);
      judge(`${name}, editor ${width}`, name, canvas, beside, false);
      await capture(`air-${name}-editor-${width}`, EDITOR);
    }
    await view(1440, 'light', 2600);
    await open('/', READY, 'light');
    await choose('email');
    await pressMailToggle({ evaluate, send }, '#mail-preview [aria-label="Load images"] [data-slot=button]', true);
    for (const size of /** @type {const} */ (['desktop', 'mobile'])) {
      await pick('Email width', size);
      const mail = await until(() => evaluate(BOXES(mailCopyIn(), 'body')), Boolean);
      judge(`${name}, email ${size}`, name, mail, WIDTHS[name][size], true);
      await evaluate(`{ const copy = document.querySelector('iframe[data-mail-copy]');
        for (const one of document.body.children) if (one !== copy) one.style.visibility = 'hidden';
        copy.style.cssText += '; visibility: visible; z-index: 99; height: 0';
        copy.style.height = copy.contentDocument.documentElement.scrollHeight + 'px'; }`);
      await capture(`air-${name}-email-${size}`, 'iframe[data-mail-copy]');
      await evaluate(`document.querySelector('iframe[data-mail-copy]').remove();
        for (const one of document.body.children) one.style.visibility = ''`);
    }
  }
  equal(wrong.join('\n'), '');
});
