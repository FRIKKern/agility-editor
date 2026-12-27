// In Chrome with a mouse: what is in the hand looks like what was picked up. Every part of a block has the size, the
// place in it and the lines of words it had on the page, and lies inside the sheet its words are on.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { carry, editor, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

const LONG = 'Bring a warm coat. The wind is colder out there than it looks from the bank.';
/** @type {[string, object][]} */
const KINDS = [
  ['a title', { type: 'heading', level: 1, heading: 'A year at the bathhouse by the harbour, and what it taught us' }],
  ['a heading', { type: 'heading', level: 2, heading: 'The water comes from the harbour and is warmed by an engine' }],
  ['a text of two lines', { type: 'paragraph', text: LONG }],
  ['a text of many lines', { type: 'paragraph', text: Array(5).fill(LONG).join(' ') }],
  ['a list', { type: 'list', items: [LONG, 'Good shoes'] }],
  ['a quote', { type: 'quote', text: LONG, attribution: 'The harbour master' }],
  ['a picture with words under it', { type: 'figure', src: '/media/start-shape.png', alt: 'A boat', caption: LONG }],
  ['a button', { type: 'action', label: 'See the boats', href: 'https://a.example/boats' }],
  ['a note', { type: 'callout', title: 'Note', text: LONG }],
];

/** Each part of the block in `at`: its size, its place, its type and the lines of its words.
 * @param {string} at */
const parts = (at) => `(() => { const block = ${at}, first = block.firstElementChild.getBoundingClientRect();
  const own = (el) => !el.closest('[data-grip], [data-resize]'), n = (x) => Math.round(x * 2) / 2;
  return [...block.querySelectorAll('*')].filter(own).map((el) => { const r = el.getBoundingClientRect();
    const css = getComputedStyle(el), words = document.createRange(); words.selectNodeContents(el);
    const lines = new Set([...words.getClientRects()].map((line) => Math.round(line.top - first.top))).size;
    return [el.localName, n(r.left - first.left), n(r.top - first.top), n(r.width), n(r.height), css.font, css.color,
      lines].join(' '); }); })()`;

for (const width of [1440, 390]) {
  test(`at ${width} px what is in the hand looks like what was picked up`, OPTIONS, async (t) => {
    const me = await openPage(t, 2, width), { evaluate, mouse, spot, key, seed, open } = me;
    for (const [what, block] of KINDS) {
      const texts = ['b0', 'b2'].map((id) => ({ id, type: 'paragraph', text: 'Bring a warm coat.' }));
      await seed([texts[0], { id: 'b1', ...block }, texts[1]].map((each, i) => ({ ...each,
        wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] })));
      await open('/', `${editor}?.readOnly === false && ${editor}.section?.blocks.length === 3`, 'light');
      await evaluate(`Promise.all([...document.images].map((i) => i.decode().catch(() => {})))
        .then(() => document.fonts.ready).then(() => true)`);
      const was = await evaluate(parts(node('b1'))), from = await spot('b1');
      ok(was.length, what);
      await carry(me, from, { x: from.x + 10, y: from.y + 60 }, 6);
      deepEqual(await evaluate(parts(`document.querySelector('[data-held] [data-block-id="b1"]')`)), was, what);
      const out = await evaluate(`(() => { const held = document.querySelector('[data-held]');
        const sheet = held.querySelector(':scope > div > [aria-hidden]')?.getBoundingClientRect();
        const words = held.querySelector('[data-block-id] > :first-child').getBoundingClientRect();
        return sheet ? Math.max(sheet.left - words.left, words.right - sheet.right, words.bottom - sheet.bottom) : -1;
      })()`);
      ok(out < 0, `${what}: ${out} px of it is outside its sheet`);
      await key('Escape');
      await mouse('mouseReleased', from);
      await until(() => evaluate(`document.querySelectorAll('[data-held]').length`), (n) => n === 0);
      equal(await evaluate(`document.querySelectorAll('[data-slot=agility-ghost]').length`), 0, what);
    }
  });
}
