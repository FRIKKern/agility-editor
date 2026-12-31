// Columns as an author writes them: Enter in one gives a second paragraph there, and then that column is the longest.
// It is still one row, on the readers' page, in the editor and in the email, and what comes after comes after it all.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { insertionOps } from '../src/chrome/palette-insertion.js';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { createM1Page } from '../src/model/m1-page.js';
import { rowAir } from '../src/geometry/row-air.js';
import { COLUMN_GAP } from '../src/ops/mail-callout-gap.js';
import { renderMailHtml, validateMailHtml } from '../src/ops/mail-render.js';
import { transformWebToMail } from '../src/ops/mail-transform.js';
import { runSteps } from '../src/ops/run-steps.js';

const schema = { type: 'page', fields: [] };
/** A row after the picture, with `more` paragraphs under the text of column `at`, as Enter puts them.
 * @param {string} kind @param {number} at @param {number} [more] */
function written(kind, at, more = 1) {
  const start = /** @type {any} */ (startPage());
  const plan = instantiateTemplate(kind, { section: start, doc: {}, schema }), ids = plan.blockIds;
  const section = /** @type {any} */ (runSteps(start, insertionOps(start, /** @type {any} */ (plan), 'img')));
  const { wide, compact } = section.layout.frames, text = ids[at * 3 + 2], added = [];
  for (let i = 0; i < more; i++) {
    const over = added.at(-1) ?? text, id = `more${i}`, [, left, end, right] = wide.places[over].area;
    section.blocks.splice(section.blocks.findIndex((/** @type {any} */ b) => b.id === over) + 1, 0,
      { id, type: 'paragraph', text: 'And one more.' });
    const low = compact.places[over].area[2];
    for (const [frame, line] of [[wide, end], [compact, low]]) for (const place of Object.values(frame.places)) {
      const [from, l, to, r] = place.area;
      // On the wide page only what the new one would cover moves down.
      if (from >= line && (frame === compact || l < right && left < r)) place.area = [from + 1, l, to + 1, r];
    }
    wide.places[id] = { area: [end, left, end + 1, right] };
    compact.places[id] = { area: [low, 1, low + 1, 9] };
    added.push(id);
  }
  return { section, ids, added };
}
/** @param {any} section */
function mail(section) {
  const ir = transformWebToMail(section), nodes = ir.chunks.flatMap((/** @type {any} */ chunk) => chunk.nodes);
  const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
  assert.equal(validateMailHtml(html, ir.ledger).ok, true);
  return { band: ir.bands.at(-1), html };
}

for (const [kind, count] of /** @type {const} */ ([['two-columns', 2], ['three-columns', 3]])) {
  for (let at = 0; at < count; at++) for (const more of [1, 2]) {
    test(`${kind}: ${more} more in column ${at + 1} belong to it everywhere`, () => {
      const { section, ids, added } = written(kind, at, more);
      for (const frame of ['wide', 'compact']) {
        const air = rowAir(section, frame, section.layout.frames[frame].places);
        for (const id of added) assert.equal(air(id), '', `${frame}: no space over ${id}`);
        assert.notEqual(air('a1'), '', `${frame}: what comes after the row has the space`);
        for (let c = 0; c < count; c++) assert.notEqual(air(ids[c * 3]), '', `${frame}: column ${c + 1}`);
      }
      const { band, html } = mail(section);
      assert.deepEqual(band?.columns, ids.flatMap((_, i) => i % 3 ? [] : [[...ids.slice(i, i + 3),
        ...(i / 3 === at ? added : [])]]));
      for (const id of added) assert.ok(!html.includes(`${COLUMN_GAP}<tr><td data-block-id="${id}"`), id);
      assert.ok(html.includes(`${COLUMN_GAP}<tr><td data-block-id="a1"`));
    });
  }
}

test('an older page, never an article: the words under its picture stay in the picture’s column in the email', () => {
  const page = /** @type {any} */ (createM1Page()), { wide, compact } = page.layout.frames;
  const [, left, end, right] = wide.places.img.area;
  page.blocks.splice(3, 0, { id: 'under', type: 'paragraph', text: 'Taken in the evening.' });
  wide.places.under = { area: [end, left, end + 1, right] };
  wide.places.a1.area = [end + 1, 2, end + 2, 8];
  compact.places.under = { area: [30, 1, 31, 9] };
  compact.places.a1.area = [31, 1, 32, 9];
  const { band, html } = mail(page);
  assert.deepEqual(band?.columns, [['p1'], ['img', 'under']]);
  assert.ok(html.includes(`${COLUMN_GAP}<tr><td data-block-id="a1"`));
});
