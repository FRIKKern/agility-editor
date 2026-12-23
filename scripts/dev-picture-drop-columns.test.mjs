// On a page with things side by side a dropped photo lands where the line showed: as wide, and right under it. In an
// article's column nothing moves in the other columns, but for what stands below the photo's own row: rows are shared.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { block, dragger, MARK } from '../test-support/drag-file.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { findChrome } from './lib/chrome.mjs';

const WORDS = 'The market opens at eight, and the first strawberries are gone by nine.';
const NEW = `${EDITOR}.section.blocks.find(({ src }) => /^data:image.jpeg/.test(src))`;
/** From the canvas's top, as the page itself may scroll. @param {string} selector */
const place = (selector) => `(() => { const { left, right, top, bottom } = ${query(selector)}.getBoundingClientRect();
  const from = ${query('[data-slot=agility-canvas]')}.getBoundingClientRect().top;
  return { left, right, top: top - from }; })()`;

/** @param {any} section @returns {string} where the photo is dropped */
function columns(section) {
  const { wide, compact } = section.layout.frames, spans = [[5, 9], [11, 15], [17, 21]];
  section.layout.article = true;
  section.blocks = spans.flatMap((_, i) => [{ id: `h${i}`, type: 'heading', level: 2, heading: `Column ${i + 1}` },
    { id: `t${i}`, type: 'paragraph', text: WORDS }, { id: `u${i}`, type: 'paragraph', text: WORDS }]);
  wide.places = Object.fromEntries(spans.flatMap(([a, b], i) => [[`h${i}`, { area: [1, a, 2, b] }],
    [`t${i}`, { area: [2, a, 3, b] }], [`u${i}`, { area: [3, a, 4, b] }]]));
  compact.places = Object.fromEntries(section.blocks.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, 9] }]));
  return 'h2';
}
/** @param {any} section @returns {string} where the photo is dropped */
function layout(section) {
  section.layout.article = false;
  const made = instantiateTemplate('split-feature', /** @type {any} */ (
    { section, doc: {}, schema: { type: 'page', fields: [] } }));
  Object.assign(section, made.state.section);
  const words = section.blocks.filter((/** @type {any} */ { type }) => type !== 'figure');
  return words.findLast((/** @type {any} */ { id }) => made.blockIds.includes(id)).id;
}

for (const [name, edit, still] of /** @type {[string, (section: any) => string, string[]][]} */ ([
  ['the third column of an article', columns, ['h0', 't0', 'h1', 't1', 'h2']], ['a layout on a free page', layout, []],
])) {
  test(`${name}: the photo lands where the line showed`, { timeout: 120000, skip: !findChrome() }, async (t) => {
    let last = '';
    const tab = await openPhotoTab(t, (section) => { last = edit(section); }), { evaluate, settled } = tab;
    const { over, drop } = await dragger(t, tab);
    const [photo] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.9, width: 1600, height: 1200,
      seed: 92 }]);
    const where = () => Promise.all(still.map((id) => evaluate(place(block(id)))));
    deepEqual(await over([['a.jpg', photo]], block(last), 0.5, 0.5), ['after', 'New picture here']);
    const line = await evaluate(place(MARK)), before = await where();
    const under = () => evaluate(still.length ? `${place(block('u0'))}.top` : '0'), was = await under();
    await drop();
    await until(() => evaluate(`Boolean(${NEW})`), 'the photo', 30000);
    await settled();
    const id = await evaluate(`${NEW}.id`), landed = await evaluate(place(block(id)));
    t.diagnostic(JSON.stringify({ line, landed }));
    ok(Math.abs(landed.left - line.left) <= 1 && Math.abs(landed.right - line.right) <= 1, 'as wide as the line');
    ok(landed.top >= line.top - 1 && landed.top - line.top <= 40, 'right under it');
    deepEqual(await where(), before, 'and what stands above it or beside it has not moved');
    if (still.length) ok(await under() > was, 'below its row the other columns come down: the photo is the higher one');
  });
}
