import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { CALLOUT_GAP, COLUMN_GAP } from '../src/ops/mail-callout-gap.js';
import { renderMailHtml, validateMailHtml } from '../src/ops/mail-render.js';
import { transformWebToMail } from '../src/ops/mail-transform.js';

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
  const empty = nodes.map((node) => node.id === 'p4' ? picture('p4', { caption: '' }) : node);
  assert.deepEqual(after(renderMailHtml(empty, { expectedSpec: spec })), ['p2', 'p3', 'p4', 'p5'], 'an empty caption');
});

test('a picture beside words stays by them on a phone too: the space stands over the row, not over the picture', () => {
  const picture = { id: 'pic', type: 'image', src: SRC, alt: 'A boat', caption: '' };
  const words = [{ id: 'head', type: 'heading', level: 2, heading: 'Boats' },
    { id: 'text', type: 'paragraph', text: 'Rent.' }];
  const sent = (/** @type {any[][]} */ columns, /** @type {number[]} */ edges) => {
    const page = createM1Page(), { wide, compact } = page.layout.frames;
    let low = 14;
    columns.forEach((column, c) => column.forEach((block, r) => {
      page.blocks.push(structuredClone(block));
      wide.places[block.id] = { area: [10 + r, edges[c], 11 + r, edges[c + 1]] };
      compact.places[block.id] = { area: [low, 1, ++low, 9] };
    }));
    const ir = transformWebToMail(page), nodes = ir.chunks.flatMap((/** @type {any} */ chunk) => chunk.nodes);
    const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
    assert.equal(validateMailHtml(html, ir.ledger).ok, true);
    return { band: ir.bands.at(-1), html };
  };
  const after = sent([words, [picture]], [5, 13, 21]), before = sent([[picture], words], [5, 13, 21]);
  assert.deepEqual([after.band?.air, before.band?.air], [0, 12]);
  for (const { html } of [after, before]) {
    assert.ok(html.slice(html.indexOf('data-block-id="a1"')).includes(`${COLUMN_GAP}<tr><td data-columns="2">`));
  }
  // Too narrow to stand beside each other, they are one column.
  const low = sent([words, [picture]], [5, 17, 21]);
  assert.deepEqual(low.band, { columns: [['head', 'text', 'pic']], widths: [] });
  assert.ok(low.html.includes('</p></td></tr><tr><td data-block-id="pic"'), 'only the text’s own space');
  // A callout has none under it, and two pictures beside each other belong to no words.
  const note = { id: 'note', type: 'callout', text: 'Mind the ice.' };
  assert.equal(sent([[note], [picture]], [5, 13, 21]).band?.air, undefined);
  assert.equal(sent([[{ ...picture, id: 'one' }], [picture]], [5, 13, 21]).band?.air, undefined);
});
