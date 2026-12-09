import assert from 'node:assert/strict';
import test from 'node:test';
import { paneDetail, renderTuiFrame, validateTuiFrame } from './tui-render.js';

const caption = 'A footpath beside the river';
const title = 'Explore the valley';
const nodes = Object.freeze([
  Object.freeze({ id: 'intro', type: 'heading', title, fieldKey: 'hero.title' }),
  Object.freeze({
    id: 'route', type: 'figure', title: 'Trail map',
    block: Object.freeze({ id: 'route', type: 'figure', binding: Object.freeze({ field: 'hero.map' }) }),
    fallback: Object.freeze({ kind: 'media', alt: caption }),
  }),
]);
const expected = {
  focusId: 'route',
  blocks: [
    { id: 'intro', fieldKey: 'hero.title', label: title },
    { id: 'route', fieldKey: 'hero.map', figure: true, alt: caption },
  ],
};

const asciiRow = (content, cols = 80) => `│ ${content.padEnd(cols - 4)} │`;
const top = `┌${'─'.repeat(78)}┐`;
const bottom = `└${'─'.repeat(78)}┘`;

test('default width has an exact headless snapshot in reading order', () => {
  const frame = renderTuiFrame(nodes);
  assert.equal(frame, [
    top, asciiRow('[focus]'), asciiRow('[field:hero.title]'), asciiRow('  ' + title), bottom,
    top, asciiRow('[field:hero.map]'), asciiRow('  Trail map'),
    asciiRow('[figure: ' + caption + ']'), bottom,
  ].join('\n'));
  assert.deepEqual(validateTuiFrame(frame, 80, { blocks: expected.blocks }), []);
});

for (const cols of [80, 100, 120]) {
  test(`renders stable ${cols}-column frames with a moved focus and both bindings`, () => {
    const options = { cols, focusId: 'route' };
    const frame = renderTuiFrame(nodes, options);
    assert.equal(frame, renderTuiFrame(structuredClone(nodes), options));
    assert.ok(frame.split('\n').every((line) => [...line].length === cols));
    assert.equal(frame.match(/\[focus\]/g)?.length, 1);
    const second = `┘\n┌${'─'.repeat(cols - 2)}┐\n${asciiRow('[focus]', cols)}`;
    assert.ok(frame.includes(second), 'focus leads the second pane');
    assert.ok(!/data-block-id|intro|route/.test(frame), 'no pane draws a block id');
    assert.ok(frame.includes('[field:hero.title]'));
    assert.ok(frame.includes('[field:hero.map]'));
    assert.ok(frame.includes('[figure: ' + caption + ']'));
    assert.deepEqual(validateTuiFrame(frame, cols, expected), []);
  });

  test(`keeps the entire focus label, badge and fallback at ${cols} columns`, () => {
    const fieldKey = 'hero.' + 'long_key'.repeat(7) + 'longkey';
    const alt = 'Aerial view of the park ' + 'path '.repeat(26) + 'map-end';
    const label = 'Heading ' + 'unbroken'.repeat(21) + ' title-end';
    const input = [{ id: 'map', type: 'image', fieldKey, title: label, fallback: { kind: 'media', alt } }];
    const frame = renderTuiFrame(input, { cols });
    const spec = { blocks: [{ id: 'map', fieldKey, label, figure: true, alt }] };
    assert.ok(frame.split('\n').every((line) => [...line].length === cols));
    assert.ok(frame.includes(`[field:${fieldKey}]`));
    assert.ok(frame.includes('title-end'));
    assert.ok(frame.includes('map-end]'));
    assert.deepEqual(validateTuiFrame(frame, cols, spec), []);

    assert.ok(validateTuiFrame(frame.replace('title-end', ' '.repeat(9)), cols, spec).length);
    assert.ok(validateTuiFrame(frame.replace('map-end', ' '.repeat(7)), cols, spec).length);
  });
}

test('media cards use a caption or a visible fallback for missing or blank alt text', () => {
  const frame = renderTuiFrame([
    { id: 'audio', type: 'audio', alt: ' \n\t', caption: 'Birdsong' },
    { id: 'embed', type: 'embed', alt: '\u200B' },
    { id: 'custom', type: 'custom', binding: { field: 'cover', mode: 'media' }, alt: 'Woodland' },
  ]);
  assert.ok(frame.includes('[figure: Birdsong]'));
  assert.ok(frame.includes('[figure: Media unavailable]'));
  assert.ok(frame.includes('[figure: Woodland]'));
  assert.deepEqual(validateTuiFrame(frame, 80, {
    blocks: [{ id: 'audio', figure: true }, { id: 'embed', figure: true },
      { id: 'custom', fieldKey: 'cover', figure: true }],
  }), []);
});

test('figure validation rejects whitespace even without an expected description', () => {
  const frame = renderTuiFrame([{ id: 'map', type: 'figure', alt: ' park ' }]);
  const spec = { blocks: [{ id: 'map', figure: true }] };
  assert.deepEqual(validateTuiFrame(frame, 80, spec), []);
  const blank = frame.replace(asciiRow('[figure: park]'), asciiRow('[figure:     ]'));
  assert.notEqual(blank, frame);
  assert.ok(validateTuiFrame(blank, 80, spec).length);
});

test('counts wide glyphs in cells and wraps whole graphemes', () => {
  const glyphs = '旅🏕️e\u0301';
  const label = glyphs.repeat(47);
  const frame = renderTuiFrame([{ id: 'map', title: label }]);
  const labelRows = frame.split('\n').filter((line) => line.startsWith('│   '));
  assert.ok(labelRows.length > 1);
  assert.equal(labelRows.map((line) => line.slice(4, -2).trimEnd()).join(''), label);
  for (const line of labelRows) {
    // Each 旅 and tent occupy two cells, while a combining mark and variation selector occupy none.
    assert.equal([...line].length + (line.match(/旅/g)?.length ?? 0) - (line.match(/\u0301/g)?.length ?? 0), 80);
    assert.ok(!line.startsWith('│   \u0301') && !line.startsWith('│   \ufe0f'));
  }
  assert.deepEqual(validateTuiFrame(frame, 80, { blocks: [{ id: 'map', label }] }), []);
});

test('terminal controls and marker-like labels cannot change the pane structure', () => {
  const id = 'a"b\n\u009b';
  const label = '[focus]\r\n[field:wrong]\t[figure: fake]\x1b[2J';
  const frame = renderTuiFrame([{ id, title: label }]);
  assert.ok(!frame.includes('a"b') && !frame.includes('data-block-id'), 'the id is never drawn');
  assert.ok(!/[\x1b\u009b\r\t]/u.test(frame));
  assert.deepEqual(validateTuiFrame(frame, 80, { blocks: [{ id, label }] }), []);
  assert.ok(validateTuiFrame(frame, 80, { blocks: [{ id, fieldKey: 'wrong' }] }).length);
  assert.ok(validateTuiFrame(frame, 80, { blocks: [{ id, figure: true }] }).length);
});

test('refuses a render that cannot keep atomic markers or an unambiguous focus', () => {
  assert.throws(() => renderTuiFrame(nodes, { cols: 79.5 }), RangeError);
  assert.throws(() => renderTuiFrame([{ id: 'b', fieldKey: 'f'.repeat(80) }]), RangeError);
  assert.ok(!renderTuiFrame([{ id: 'b'.repeat(80) }]).includes('bb'), 'an id too long for a row is not drawn');
  assert.throws(() => renderTuiFrame([{ id: 'b', fieldKey: 'a', binding: { field: 'b' } }]), TypeError);
  assert.throws(() => renderTuiFrame([{ id: 'b', fieldKey: 'bad]key' }]), TypeError);
  assert.throws(() => renderTuiFrame([nodes[0], nodes[0]]), TypeError);
  assert.throws(() => renderTuiFrame(nodes, { focusId: 'missing' }), TypeError);
});

test('an empty frame has borders and no focus', () => {
  const text = renderTuiFrame([]);
  assert.equal(text, [top, bottom].join('\n'));
  assert.deepEqual(validateTuiFrame(text, 80, { blocks: [] }), []);
  assert.ok(validateTuiFrame('', 80, { blocks: [] }).length);
  assert.ok(validateTuiFrame(text, 80, expected).length);
  assert.ok(validateTuiFrame(text, 80, { blocks: [], focusId: 'missing' }).length);
});

/** @type {[string, (text: string) => string][]} */
const plants = [
  ['overflow', (text) => text.replace(top, top + '─')],
  ['wide glyph overflow with the same character count', (text) => text.replace('Trail map', '山rail map')],
  ['clipped border', (text) => text.replace(asciiRow('  ' + title), asciiRow('  ' + title).slice(0, -1))],
  ['overwritten border', (text) => text.replace(top, top.slice(0, -1) + '┘')],
  ['missing closing border', (text) => text.slice(0, -bottom.length - 1)],
  ['terminal control', (text) => text.replace('Trail map', 'Trail\x1bmap')],
  ['missing pane', (text) => text.split(/(?<=┘)\n(?=┌)/u).slice(1).join('\n')],
  ['duplicate pane', (text) => { const [first] = text.split(/(?<=┘)\n(?=┌)/u); return `${first}\n${first}`; }],
  ['reordered panes', (text) => text.split(/(?<=┘)\n(?=┌)/u).reverse().join('\n')],
  ['dropped field', (text) => text.replace(asciiRow('[field:hero.title]') + '\n', '')],
  ['clipped field', (text) => text.replace(asciiRow('[field:hero.title]'), asciiRow('[field:hero.tit]'))],
  ['swapped fields', (text) => text.split('\n').map((line) => {
    if (line === asciiRow('[field:hero.title]')) return asciiRow('[field:hero.map]');
    if (line === asciiRow('[field:hero.map]')) return asciiRow('[field:hero.title]');
    return line;
  }).join('\n')],
  ['missing focus', (text) => text.replace(asciiRow('[focus]') + '\n', '')],
  ['duplicate focus', (text) => text.replace(asciiRow('[focus]'), Array(2).fill(asciiRow('[focus]')).join('\n'))],
  ['focus on the wrong block', () => renderTuiFrame(nodes, { focusId: 'intro' })],
  ['dropped figure', (text) => text.replace(asciiRow('[figure: ' + caption + ']') + '\n', '')],
  ['empty figure', (text) => text.replace(asciiRow('[figure: ' + caption + ']'), asciiRow('[figure: ]'))],
  ['unclosed figure', (text) => text.replace(asciiRow('[figure: ' + caption + ']'), asciiRow('[figure: ' + caption))],
];

for (const [name, plant] of plants) {
  test(`validation fails closed on ${name}`, () => {
    const frame = renderTuiFrame(nodes, { focusId: 'route' });
    assert.deepEqual(validateTuiFrame(frame, 80, expected), []);
    const faulty = plant(frame);
    assert.notEqual(faulty, frame);
    assert.ok(validateTuiFrame(faulty, 80, expected).length);
  });
}

test('a callout pane draws its body under its title, a quote pane its attribution under its text', () => {
  const callout = { id: 'note', type: 'callout', title: 'Take note',
    block: { id: 'note', type: 'callout', title: 'Take note', text: 'Add a key detail.' } };
  const quote = { id: 'q', type: 'quote', title: 'Good tools stay out of the way.',
    block: { id: 'q', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' } };
  const frame = renderTuiFrame([callout, quote], { cols: 60 });
  const row = (content) => asciiRow(content, 60), rule = '─'.repeat(58);
  assert.equal(frame, [
    `┌${rule}┐`, row('[focus]'), row('▌ Take note'), row('▌'),
    row('▌ Add a key detail.'), `└${rule}┘`,
    `┌${rule}┐`, row('  Good tools stay out of the way.'), row(''),
    row('  — A designer'), `└${rule}┘`,
  ].join('\n'));
  const note = { id: 'note', type: 'callout' };
  const detail = [{ ...note, detail: ['Add a key detail.'] }, { id: 'q', detail: ['— A designer'] }];
  assert.deepEqual(validateTuiFrame(frame, 60, { blocks: detail }), []);
  assert.deepEqual(validateTuiFrame(frame, 60, { blocks: [note, { id: 'q' }] }), [], 'detail is optional');
});

test('a pane that drops a callout body or a quote attribution fails its expected detail', () => {
  const quote = { id: 'q', type: 'quote', title: 'Words', block: { id: 'q', type: 'quote', text: 'Words' } };
  const dropped = renderTuiFrame([quote], { cols: 60 });
  assert.deepEqual(validateTuiFrame(dropped, 60, { blocks: [{ id: 'q', detail: ['— A designer'] }] })
    .map(({ code, path }) => `${code}:${path}`), ['detail:q']);
  const long = 'A body long enough to wrap onto a second row of this narrow pane, kept whole.';
  const callout = { id: 'c', type: 'callout', title: 'T', block: { id: 'c', type: 'callout', title: 'T', text: long } };
  const wrapped = renderTuiFrame([callout], { cols: 40 });
  assert.deepEqual(validateTuiFrame(wrapped, 40, { blocks: [{ id: 'c', type: 'callout', detail: [long] }] }), [],
    'read back whole');
  assert.deepEqual(validateTuiFrame(dropped, 60, { blocks: [{ id: 'q', detail: /** @type {any} */ ('not a list') }] })
    .map(({ code }) => code), ['spec']);
});

test('a callout with no title, or whose label is its body, repeats nothing', () => {
  const block = { id: 'c', type: 'callout', text: 'Only a body' };
  assert.deepEqual(paneDetail({ id: 'c', title: 'Only a body', block }), []);
  const titled = { ...block, title: 'Heads up' };
  assert.deepEqual(paneDetail({ id: 'c', title: 'Only a body', block: titled }), ['Heads up']);
  assert.deepEqual(paneDetail({ id: 'p', title: 'x', block: { id: 'p', type: 'paragraph', text: 'y' } }), []);
});
