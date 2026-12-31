import assert from 'node:assert/strict';
import test from 'node:test';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { createM1Page } from '../src/model/m1-page.js';
import { CALLOUT_GAP, COLUMN_GAP, NUMBERS_GAP } from '../src/ops/mail-callout-gap.js';
import { renderMailArticle, renderMailHtml, validateMailHtml } from '../src/ops/mail-render.js';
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

test('pictures from + Block, their captions empty or only spaces, have it too, also after two in a row', () => {
  const add = (/** @type {any} */ section, /** @type {string} */ id) => instantiateTemplate(id, { section, doc: {},
    schema: { type: 'page', fields: [] } }).state.section;
  const page = add(add(createM1Page(), 'image'), 'image'), [first, second] = page.blocks.slice(-2);
  for (const caption of ['', '   ']) {
    assert.equal(String(first.caption).trim(), '');
    for (const block of [first, second]) Object.assign(block, { src: SRC, alt: 'A boat', caption });
    const ir = transformWebToMail(page), options = { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands };
    const nodes = ir.chunks.flatMap((/** @type {any} */ chunk) => chunk.nodes);
    for (const html of [renderMailHtml(nodes, options), renderMailArticle(nodes, options).html]) {
      assert.ok(html.includes(`${CALLOUT_GAP}<tr><td data-block-id="${second.id}"`), JSON.stringify(caption));
      assert.doesNotMatch(html, /<p[^>]*>\s*<\/p>/, 'no empty line for the caption');
    }
  }
  const picture = (/** @type {string} */ id) => ({ id, type: 'image', content: { src: SRC, alt: id, caption: '' } });
  const html = renderMailArticle(['left', 'right', 'after'].map(picture),
    { bands: [{ columns: [['left'], ['right']], widths: [256, 256] }] }).html;
  assert.ok(html.includes(`${COLUMN_GAP}<tr><td data-block-id="after"`), 'what comes after the row has 48 px over it');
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

test('after a row that only ends on a number there are 48 px, and 32 after one of numbers alone', () => {
  const number = (/** @type {string} */ id) =>
    ({ id, type: 'callout', content: { tone: 'metric', title: '42', text: 'plots' } });
  const picture = (/** @type {string} */ id) => ({ id, type: 'image', content: { src: SRC, alt: id } });
  const words = { id: 'text', type: 'paragraph', content: { text: 'Rent one.' } };
  const over = (/** @type {any[]} */ row, /** @type {number[]} */ widths) => {
    const bands = [{ columns: row.map(({ id }) => [id]), widths }];
    const html = renderMailHtml([...row, picture('after')], { bands });
    return [COLUMN_GAP, NUMBERS_GAP].findIndex((gap) => html.includes(`${gap}<tr><td data-block-id="after"`));
  };
  assert.equal(over([picture('left'), number('one')], [256, 256]), 0, 'a picture beside a number');
  assert.equal(over([words, number('one')], []), 0, 'below each other');
  assert.equal(over([number('one'), number('two')], [256, 256]), 1);
});

test('three pictures beside each other come one below the other, 48 px over each', () => {
  const page = createM1Page();
  for (const [index, id] of ['m1', 'm2', 'm3'].entries()) {
    page.blocks.push({ type: 'image', id, src: SRC, alt: id });
    page.layout.frames.wide.places[id] = { area: [10, 1 + 7 * index, 13, 8 + 7 * index] };
    page.layout.frames.compact.places[id] = { area: [14 + 3 * index, 1, 17 + 3 * index, 9] };
  }
  const ir = transformWebToMail(page), nodes = ir.chunks.flatMap(({ nodes }) => nodes);
  const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
  assert.deepEqual(ir.bands.at(-1)?.widths, []);
  for (const id of ['m1', 'm2', 'm3']) assert.ok(html.includes(`${COLUMN_GAP}<tr><td data-block-id="${id}"`), id);
  assert.equal(html.includes(CALLOUT_GAP), false);
});

test('where columns come one below the other, a picture belongs to its own heading', () => {
  const page = createM1Page(), { wide, compact } = page.layout.frames, spec = [];
  for (const [index, key] of ['x', 'y', 'z'].entries()) {
    const parts = [{ type: 'image', src: SRC, alt: key, caption: '' }, { type: 'heading', level: 2, heading: key },
      { type: 'paragraph', text: 'Rent one.' }];
    for (const [row, part] of parts.entries()) {
      const id = `${key}${row}`;
      spec.push(id);
      page.blocks.push({ id, ...part });
      wide.places[id] = { area: [10 + row, 4 + 6 * index, 11 + row, 10 + 6 * index] };
      compact.places[id] = { area: [14 + 3 * index + row, 1, 15 + 3 * index + row, 9] };
    }
  }
  page.blocks.push({ id: 'end', type: 'heading', level: 2, heading: 'End' });
  wide.places.end = { area: [13, 5, 14, 21] };
  compact.places.end = { area: [23, 1, 24, 9] };
  const ir = transformWebToMail(page), nodes = ir.chunks.flatMap(({ nodes }) => nodes);
  const html = renderMailHtml(nodes, { expectedSpec: ir.ledger, sectionId: ir.id, bands: ir.bands });
  const over = Object.fromEntries([...spec, 'end'].map((id) => [id, [COLUMN_GAP, CALLOUT_GAP].findIndex((gap) =>
    html.includes(`${gap}<tr><td data-block-id="${id}"`))]));
  const none = { x2: -1, y2: -1, z2: -1 };
  assert.deepEqual(over, { x0: 0, y0: 0, z0: 0, x1: 1, y1: 1, z1: 1, ...none, end: 0 });
  assert.match(html, /data-block-id="x1"><h2 style="margin-top: 0;"/, 'its space is the gap');
  assert.match(html, /data-block-id="end"><h2 style="margin-top: 0;"/);
  assert.equal(validateMailHtml(html, ir.ledger).ok, true);
  const start = html.slice(0, html.indexOf('<tr>')), end = '</tbody></table>';
  for (const [name, bad] of Object.entries({ 'first of all': html.replace(start, start + COLUMN_GAP),
    'twice': html.replace(COLUMN_GAP, COLUMN_GAP + COLUMN_GAP), 'with the other': html.replace(COLUMN_GAP,
      COLUMN_GAP + CALLOUT_GAP), 'last of all': `${html.slice(0, -end.length)}${COLUMN_GAP}${end}` })) {
    assert.equal(validateMailHtml(bad, ir.ledger).ok, false, name);
  }
});
