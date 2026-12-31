// How Email draws a quote (mail-render.js, mail-cells.js) and how the mail grammar reads it back (mail-markup.js): a
// ruled, indented cell, its words slanted, its attribution after the dash Web and Terminal show; none with no
// attribution. Two ruled cells in a row get the gap a callout pair gets, so their rules stay apart.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CALLOUT_GAP } from './mail-callout-gap.js';
import { CALLOUT_CELL, QUOTE_CELL } from './mail-cells.js';
import { renderMailPlainText } from './mail-envelope.js';
import { DESCRIPTION_STYLE } from './mail-markup.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const quote = (id, attribution) => ({ id, type: 'quote', content: { text: 'Good tools stay out of the way.',
  ...(attribution === undefined ? {} : { attribution }) } });
const paragraph = (id) => ({ id, type: 'paragraph', content: { text: 'Plain words.' } });
const callout = (id) => ({ id, type: 'callout', content: { title: 'Note', text: 'A detail.' } });
const codes = (html, spec) => validateMailHtml(html, spec).findings.map(({ code }) => code);
const spec = (...entries) => ({ entries: entries.map(([id, sourceType]) => ({ id, boundFieldRefs: [], sourceType })) });

test('a quote is a ruled, indented cell: its words slanted, then the attribution after a dash', () => {
  const html = renderMailHtml([quote('q', 'A designer')]);
  assert.ok(html.includes(`<td data-block-id="q"${QUOTE_CELL}><p${DESCRIPTION_STYLE} dir="auto">`
    + 'Good tools stay out of the way.</p><p dir="auto">— A designer</p></td>'), html);
  assert.deepEqual(codes(html, spec(['q', 'quote'])), []);
});

test('a quote with no attribution keeps its rule and draws no dash line', () => {
  for (const attribution of [undefined, '', '   ']) {
    const html = renderMailHtml([quote('q', attribution)]);
    assert.ok(html.includes(`${QUOTE_CELL}><p${DESCRIPTION_STYLE} dir="auto">`
      + 'Good tools stay out of the way.</p></td>'), html);
    assert.ok(!html.includes('—'), `${JSON.stringify(attribution)}: no dash`);
  }
});

test('two ruled cells in a row are kept apart, a quote pair as a callout pair is', () => {
  const pair = renderMailHtml([quote('a', 'One'), quote('b', 'Two')]);
  assert.ok(pair.includes(`</td></tr>${CALLOUT_GAP}<tr><td data-block-id="b"${QUOTE_CELL}>`), pair);
  const mixed = renderMailHtml([callout('c'), quote('q', 'One'), paragraph('p')]);
  assert.ok(mixed.includes(`</td></tr>${CALLOUT_GAP}<tr><td data-block-id="q"${QUOTE_CELL}>`), mixed);
  assert.ok(mixed.includes('</td></tr><tr><td data-block-id="p">'), 'no gap before a plain paragraph');
  assert.deepEqual(codes(pair), []);
  assert.deepEqual(codes(mixed), []);
});

test('the grammar refuses a quote cell or a gap where they do not belong', () => {
  const html = renderMailHtml([paragraph('p'), quote('q', 'One')]);
  assert.deepEqual(codes(html, spec(['p', 'paragraph'], ['q', 'quote'])), []);
  assert.deepEqual(codes(html, spec(['p', 'paragraph'], ['q', 'paragraph'])), ['mail-markup'],
    'a paragraph has no rule');
  assert.deepEqual(codes(html.replace(QUOTE_CELL, ''), spec(['p', 'paragraph'], ['q', 'quote'])), ['mail-markup'],
    'a quote keeps its rule');
  assert.deepEqual(codes(html.replace(QUOTE_CELL, CALLOUT_CELL), spec(['p', 'paragraph'], ['q', 'quote'])),
    ['mail-markup'], 'a quote is not a callout');
  assert.deepEqual(codes(html.replace('<tr><td data-block-id="q"', `${CALLOUT_GAP}<tr><td data-block-id="q"`)),
    ['mail-markup'], 'no gap after a plain paragraph');
});

test('the plain-text part gives the attribution the same dash', () => {
  const block = { id: 'q', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' };
  assert.equal(renderMailPlainText({ blocks: [block] }), 'Good tools stay out of the way.\n— A designer');
  assert.equal(renderMailPlainText({ blocks: [{ ...block, attribution: '' }] }), 'Good tools stay out of the way.');
});
