// How Email draws a quote (mail-render.js, mail-cells.js) and how the mail grammar reads it back (mail-markup.js): a
// ruled, indented cell, its words slanted, its attribution after the dash Web and Terminal show; none with no
// attribution. Two ruled cells in a row get the gap a callout pair gets, so their rules stay apart.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QUOTE_CELL } from './mail-cells.js';
import { renderMailPlainText } from './mail-envelope.js';
import { DESCRIPTION_STYLE } from './mail-markup.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const quote = (id, attribution) => ({ id, type: 'quote', content: { text: 'Good tools stay out of the way.',
  ...(attribution === undefined ? {} : { attribution }) } });
const codes = (html, spec) => validateMailHtml(html, spec).findings.map(({ code }) => code);
const spec = (...entries) => ({ entries: entries.map(([id, sourceType]) => ({ id, boundFieldRefs: [], sourceType })) });

test('a quote is a ruled, indented cell: its words slanted, then the attribution after a dash', () => {
  const html = renderMailHtml([quote('q', 'A designer')]);
  assert.ok(html.includes(`<td data-block-id="q"${QUOTE_CELL}><p${DESCRIPTION_STYLE} dir="auto">`
    + 'Good tools stay out of the way.</p><p dir="auto">— A designer</p></td>'), html);
  assert.deepEqual(codes(html, spec(['q', 'quote'])), []);
});

test('the plain-text part gives the attribution the same dash', () => {
  const block = { id: 'q', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };
  assert.equal(renderMailPlainText({ blocks: [block] }), 'Good tools stay out of the way.\n— A designer');
  assert.equal(renderMailPlainText({ blocks: [{ ...block, attribution: '' }] }), 'Good tools stay out of the way.');
});
