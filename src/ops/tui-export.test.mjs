import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectSectionWithDoc } from '../model/binding.js';
import { exportTuiPlainText, exportTuiStyledFrame, verifyTuiExportParity } from './tui-export.js';
import { transformWebToTui } from './tui-transform.js';

const sgr = /\x1b\[[01247]m/g;
const controls = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;
const strip = (text) => text.replace(sgr, '');
const findings = (first, next) => verifyTuiExportParity(first, next).findings.map(({ code }) => code);
const projection = (text) => ({ blocks: [{ id: 'copy', type: 'paragraph', text }] });

function checkpoint() {
  return {
    stage: 1, docId: 'story',
    doc: { type: 'page', sections: [{ id: 'intro', blocks: [
      { id: 'title', type: 'heading', heading: 'Briefing' },
      { id: 'copy', type: 'paragraph', text: 'Details', binding: { field: 'story.title', mode: 'text' },
        intent: { boundFieldRefs: ['story.title', 'story.visible', 'story.count'] } },
    ] }] },
    schema: { type: 'page', fields: [] },
    values: { story: { title: 'First edition', visible: false, count: 0 } },
  };
}

function overlay(first = checkpoint()) {
  const { blocks } = first.doc.sections[0];
  const candidate = { surface: 'tui', blocks: structuredClone(blocks), values: structuredClone(first.values) };
  return { stage: 2, base: 'saved', overlays: { tui: { decision: 'use-stage-2', candidate } } };
}

test('exports deterministic plain text and line-local monochrome attributes', () => {
  const input = checkpoint();
  const plain = exportTuiPlainText(input);
  const styled = exportTuiStyledFrame(input, { focusId: 'copy' });
  assert.equal(plain.text, [
    '[title]', 'Briefing', '', '[copy]', 'Details', 'doc.story.count = 0',
    'doc.story.title = First edition', 'doc.story.visible = false',
  ].join('\n'));
  assert.equal(plain.text.split('\n').some((line) => controls.test(line)), false);
  assert.deepEqual(exportTuiPlainText(structuredClone(input)), plain);
  assert.equal(strip(styled.text), plain.text);
  assert.match(styled.text, /\x1b\[1mBriefing\x1b\[0m/);
  assert.match(styled.text, /\x1b\[2m\[copy\]\x1b\[0m/);
  assert.match(styled.text, /\x1b\[4mdoc\.story\.count = 0\x1b\[0m/);
  assert.match(styled.text, /\x1b\[7mDetails\x1b\[0m/);
  for (const line of styled.text.split('\n').filter(Boolean)) assert.ok(line.endsWith('\x1b[0m'));
});

test('strips escape commands, their payloads and other controls from all displayed inputs', () => {
  const injected = 'A\x1b[38;5;6mB\x9b2JC\x1b]52;c;payload\x07D\x9d8;;link-payload\x9cE' +
    '\x1bPpayload\x1b\\F\x1b]payload\x1b\\G\x1b(BH\x1b[3\x085mI\x00\x08\x7f\x85\u202eJ\x1b]payload';
  const input = { blocks: [{ id: 'item\x1b[2J', text: injected, binding: { field: 'value' } }],
    values: { value: injected } };
  const plain = exportTuiPlainText(input);
  const styled = exportTuiStyledFrame(input);
  assert.equal(plain.text, '[item]\nABCDEFGHIJ\ndoc.value = ABCDEFGHIJ');
  assert.equal(strip(styled.text), plain.text);
  assert.ok(!controls.test(plain.blocks[0].fields[0].value));
  assert.equal(JSON.parse(plain.blocks[0].fields[0].value), injected);
  assert.equal(exportTuiPlainText(projection('a\r\nb\tc\u2028d')).text, '[copy]\na\nb c\nd');
});

test('wraps terminal cells without splitting emoji, combining marks, flags or fullwidth characters', () => {
  const input = projection('ab界e\u0301👩🏽‍💻🇳🇴１z');
  const expected = ['[cop', 'y]', 'ab界', 'e\u0301👩🏽‍💻', '🇳🇴１', 'z'];
  assert.deepEqual(exportTuiPlainText(input, { cols: 4 }).text.split('\n'), expected);
  assert.deepEqual(strip(exportTuiStyledFrame(input, { cols: 4 }).text).split('\n'), expected);
  assert.equal(exportTuiPlainText(projection('界🇳🇴'), { cols: 2 }).text, '[c\nop\ny]\n界\n🇳🇴');
});

test('fits Hangul Jamo syllables in two cells', () => {
  const text = '\u1100\u1161\u11a8\u1100\ud7b0\ud7cb';
  const { text: output } = exportTuiPlainText(projection(text), { cols: 2 });
  assert.equal(output, `[c\nop\ny]\n${text.slice(0, 3)}\n${text.slice(3)}`);
});

test('clips prose with a whole-cell ellipsis and wraps identity and field rows losslessly', () => {
  const input = { blocks: [{ id: 'opening', text: 'e\u0301👩🏽‍💻界x', binding: { field: 'title' } }],
    values: { title: 'A long title' } };
  const output = exportTuiPlainText(input, { cols: 3, maxLines: 1 });
  assert.equal(output.text, '[op\neni\nng]\ne\u0301…\ndoc\n.ti\ntle\n = \nA l\nong\n ti\ntle');
  assert.equal(exportTuiPlainText(projection('abc'), { cols: 3, maxLines: 1 }).text, '[co\npy]\nabc');
  assert.equal(exportTuiPlainText(projection('abc\nz'), { cols: 3, maxLines: 1 }).text, '[co\npy]\nab…');
});

test('compares the Stage 1 snapshot with the Stage 2 candidate through a JSON round trip', () => {
  const input = checkpoint();
  const next = overlay(input);
  next.overlays.tui.candidate.blocks[1].text = 'Notes with a different line break';
  const first = exportTuiPlainText(input, { cols: 25 });
  const candidate = exportTuiStyledFrame(next, { cols: 16, maxLines: 1 });
  assert.deepEqual(verifyTuiExportParity(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(candidate))),
    { ok: true, findings: [] });
});

test('checks emitted TUI node order and compares values projected into the node content', () => {
  const section = { type: /** @type {const} */ ('section'), id: 'intro', blocks: [
    { id: 'one', type: 'heading', binding: { field: 'title', mode: /** @type {const} */ ('text') } },
    { id: 'two', type: 'paragraph', text: 'Details' },
  ] };
  const values = { title: 'Live title' };
  const input = { doc: section, values };
  const terminal = transformWebToTui(projectSectionWithDoc(section, values), { cols: 40 });
  const first = exportTuiPlainText(input);
  assert.deepEqual(findings(first, exportTuiStyledFrame(terminal)), []);
  terminal.nodes[0].block.content = 'Stale title';
  assert.deepEqual(findings(first, exportTuiStyledFrame(terminal)), ['field-value']);
  terminal.nodes[0].block.content = values.title;
  terminal.nodes.reverse();
  assert.deepEqual(findings(first, exportTuiStyledFrame(terminal)), ['reading-order']);
});

test('detects omitted or added blocks, moved bindings and value changes hidden by display formatting', () => {
  const first = exportTuiPlainText(checkpoint());
  for (const change of [
    ({ blocks }) => blocks.pop(),
    ({ blocks }) => blocks.push({ id: 'extra', type: 'heading', heading: 'Appendix' }),
  ]) {
    const next = overlay();
    change(next.overlays.tui.candidate);
    assert.deepEqual(findings(first, exportTuiStyledFrame(next)), ['reading-order']);
  }
  for (const change of [
    ({ values }) => { values.story.count = '0'; },
    ({ values }) => { values.story.title = 'First\x1b[0m edition'; },
    ({ values }) => { delete values.story.visible; },
    ({ blocks }) => { blocks[0].binding = blocks[1].binding; delete blocks[1].binding; },
  ]) {
    const next = overlay();
    change(next.overlays.tui.candidate);
    assert.ok(findings(first, exportTuiStyledFrame(next)).includes('field-value'));
  }
});

test('preserves typed structured field values independent of member order and keeps missing fields explicit', () => {
  const input = { blocks: [{ id: 'image', binding: { field: 'hero.image', fallback: 'Awaiting image' } }],
    values: { hero: { image: { alt: 'Trail entrance', src: '/trail' } } } };
  const first = exportTuiPlainText(input);
  const next = structuredClone(input);
  next.values.hero.image = { src: '/trail', alt: 'Trail entrance' };
  assert.deepEqual(findings(first, exportTuiStyledFrame(next)), []);
  next.values.hero.image.src = '/other';
  assert.deepEqual(findings(first, exportTuiStyledFrame(next)), ['field-value']);
  delete next.values.hero.image;
  assert.match(exportTuiPlainText(next).text, /doc\.hero\.image = Awaiting image/);
});

test('rejects forged bytes, including unsafe terminal attributes and an unbalanced reset', () => {
  const input = checkpoint();
  const first = exportTuiPlainText(input);
  const next = exportTuiStyledFrame(input);
  for (const text of [next.text.replace('Briefing', 'Changed'), next.text + '\x1b[31m', next.text.slice(0, -4)]) {
    assert.deepEqual(findings(first, { ...next, text }), ['artifact']);
  }
  const [title, copy] = next.blocks;
  const fields = [{ field: 'story.count', value: '9' }, ...copy.fields.slice(1)];
  const forged = { ...next, blocks: [title, { ...copy, fields }] };
  assert.deepEqual(findings(first, forged), ['artifact']);
});

test('reads own data only and never invokes getters, array accessors or coercion hooks', () => {
  let invoked = 0;
  const getter = () => { invoked++; throw new Error('accessor ran'); };
  const input = { blocks: [{ id: 'item', binding: { field: 'value', fallback: 'Fallback' } }],
    values: Object.create(Object.defineProperty({}, 'value', { get: getter })) };
  const first = exportTuiPlainText(input);
  assert.equal(first.text, '[item]\ndoc.value = Fallback');
  const values = Object.defineProperty({}, 'value', { get: getter });
  const blocks = Object.defineProperty(input.blocks.slice(), 0, { get: getter });
  const opts = Object.defineProperty({}, 'cols', { get: getter });
  const artifact = Object.defineProperty({ ...first }, 'text', { get: getter });
  assert.throws(() => exportTuiPlainText({ ...input, values }), /own data/);
  assert.throws(() => exportTuiStyledFrame({ ...input, blocks }), /own data/);
  assert.throws(() => exportTuiPlainText(input, opts), /own data/);
  assert.deepEqual(findings(first, artifact), ['artifact']);
  const key = Object.defineProperty({}, 'toString', { get: getter });
  assert.throws(() => exportTuiPlainText({ blocks: [{ id: 'item', boundFieldRefs: [key, 'good'] }] }), /safe/);
  assert.equal(invoked, 0);
});

test('returns deeply frozen detached artifacts and diagnostics', () => {
  const input = checkpoint();
  const first = exportTuiPlainText(input);
  const before = JSON.stringify(first);
  input.values.story.title = 'Changed';
  const next = exportTuiStyledFrame(input);
  assert.equal(JSON.stringify(first), before);
  for (const item of [first, first.blocks, first.blocks[1], first.blocks[1].fields, first.blocks[1].fields[0], next]) {
    assert.ok(Object.isFrozen(item));
  }
  const report = verifyTuiExportParity(first, next);
  assert.equal(report.ok, false);
  assert.ok(Object.isFrozen(report) && Object.isFrozen(report.findings) && Object.isFrozen(report.findings[0]));
});

test('rejects empty input, invalid dimensions and unsafe or duplicate identities', () => {
  for (const cols of [0, 1, 2.5, Infinity, NaN]) {
    assert.throws(() => exportTuiPlainText(projection('Text'), { cols }), RangeError);
  }
  assert.throws(() => exportTuiStyledFrame(projection('Text'), { maxLines: 0 }), RangeError);
  assert.throws(() => exportTuiPlainText({ blocks: [] }), /at least one block/);
  assert.throws(() => exportTuiPlainText({ blocks: [{ id: '\u200b' }] }), /visible/);
  assert.throws(() => exportTuiPlainText({ blocks: [{ id: 'a' }, { id: 'a\x1b[0m' }] }), /unique/);
  assert.throws(() => exportTuiPlainText({ blocks: [{ id: 'a', binding: { field: 'data.__proto__' } }] }), /safe/);
  const first = exportTuiPlainText({ blocks: [{ id: 'a\x1b[0m' }] });
  const next = exportTuiStyledFrame({ blocks: [{ id: 'a' }] });
  assert.equal(strip(next.text), first.text);
  assert.deepEqual(findings(first, next), ['reading-order']);
  assert.equal(verifyTuiExportParity({}, {}).ok, false);
});

test('rejects sparse lists, subclasses and dual roots', () => {
  class Custom extends Array {}
  const arrays = [[, 'hi'], Array(1_000_000), new Custom('hi'), Object.assign([, 'hi'], { extra: true })];
  for (const text of arrays) {
    assert.throws(() => exportTuiPlainText(projection(text)), /dense/);
  }
  const { blocks } = projection('Hi');
  assert.throws(() => exportTuiStyledFrame({ sections: [{ blocks }], blocks }), /both sections and blocks/);
});
