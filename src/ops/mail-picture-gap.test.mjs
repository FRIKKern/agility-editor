import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { CALLOUT_GAP } from './mail-callout-gap.js';
import { renderMailHtml, validateMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';

const SRC = 'https://example.com/a.png';

test('two pictures in a row have space between them, unless the first has a caption', () => {
  const picture = (id, more) => ({ id, type: 'image', content: { src: SRC, alt: id, ...more } });
  const nodes = [picture('p1'), picture('p2'), picture('p3'), picture('p4', { caption: 'A caption' }), picture('p5'),
    { id: 'words', type: 'paragraph', content: { text: 'Words' } }, picture('p6')];
  const spec = { entries: nodes.map(({ id, type }) => ({ id, sourceType: type, boundFieldRefs: [] })) };
  const after = (html) => nodes.slice(1).filter(({ id }) =>
    html.includes(`${CALLOUT_GAP}<tr><td data-block-id="${id}"`)).map(({ id }) => id);
  const html = renderMailHtml(nodes, { expectedSpec: spec });
  assert.deepEqual(after(html), ['p2', 'p3', 'p4'], 'a caption and a paragraph have their own');
  assert.equal(validateMailHtml(html.replaceAll(CALLOUT_GAP, ''), spec).ok, true, 'older mail remains readable');
  for (const id of ['p1', 'p5', 'words', 'p6']) {
    const bad = html.replace(`<tr><td data-block-id="${id}"`, (row) => CALLOUT_GAP + row);
    assert.notEqual(bad, html, id);
    assert.equal(validateMailHtml(bad, spec).ok, false, id);
  }
  const bands = [{ columns: [['p1'], ['p2']], widths: [256, 256] }];
  assert.deepEqual(after(renderMailHtml(nodes, { expectedSpec: spec, bands })), ['p4'], 'not across a column or band');
});

test('three pictures beside each other come one below the other with space between them', () => {
  const page = createM1Page();
  for (const [index, id] of ['m1', 'm2', 'm3'].entries()) {
    page.blocks.push({ type: 'image', id, src: SRC, alt: id });
    page.layout.frames.wide.places[id] = { area: [10, 1 + 7 * index, 13, 8 + 7 * index] };
    page.layout.frames.compact.places[id] = { area: [14 + 3 * index, 1, 17 + 3 * index, 9] };
  }
  const ir = transformWebToMail(page), nodes = ir.chunks.flatMap(({ nodes }) => nodes);
  const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
  assert.equal(ir.bands.length, 1, 'only the text and figure above them are columns');
  for (const id of ['m2', 'm3']) assert.ok(html.includes(`${CALLOUT_GAP}<tr><td data-block-id="${id}"`), id);
  assert.equal(html.split(CALLOUT_GAP).length, 3, 'two spaces in all');
});
