import assert from 'node:assert/strict';
import test from 'node:test';
import { serializeClipboard, parseClipboard, normalizePaste } from './clipboard.js';

/** @typedef {import('./clipboard.js').ClipboardBlock} ClipboardBlock */
/** @typedef {import('./clipboard.js').PasteOptions} PasteOptions */
/** @typedef {(payload: unknown, options?: PasteOptions) => import('./clipboard.js').PasteResult} Paste */

/** @type {ClipboardBlock} */
const title = {
  id: 'title', type: 'heading', heading: 'Stored title', role: 'banner', level: 1,
  appearance: { ink: 'token:ink.main' },
  binding: { field: 'page.title', mode: 'text', fallback: 'Fallback title' },
};
const note = { type: 'paragraph', id: 'note', content: { nodes: [{ id: 'mark', text: 'Body' }] } };
const wire = serializeClipboard([title, note]);

/** @type {import('../model/binding.js').DocSchema} */
const schema = {
  type: 'page',
  fields: [
    { name: 'page.title', type: 'string', title: 'Title' },
    { name: 'article.title', type: 'text', title: 'Article title' },
    { name: 'page.count', type: 'number', title: 'Count' },
  ],
};

test('clipboard round-trips block contents, token names, bindings and reading order deterministically', () => {
  /** @type {ClipboardBlock} */
  const reordered = {
    binding: { fallback: 'Fallback title', mode: 'text', field: 'page.title' },
    appearance: title.appearance, level: title.level, role: title.role, heading: title.heading,
    type: title.type, id: title.id,
  };
  assert.equal(serializeClipboard([reordered, note]), wire);
  assert.deepEqual(parseClipboard(wire), { kind: 'agility-clipboard', version: 1, blocks: [title, note] });
  const formatted = JSON.stringify(parseClipboard(wire), null, 2);
  assert.equal(serializeClipboard(parseClipboard(formatted).blocks), wire);
  assert.notEqual(serializeClipboard([note, title]), wire);
});

test('clipboard text can contain JSON punctuation, escaped quotes and braces', () => {
  const content = 'A \\ and "label": {"nested"} with a newline\n.';
  const block = { ...note, content };
  assert.deepEqual(parseClipboard(serializeClipboard([block])).blocks, [block]);
});

test('serializer refuses input that cannot be transported as plain JSON', () => {
  const sparse = new Array(1);
  const accessors = Object.defineProperty({}, 'value', {
    enumerable: true,
    get() { assert.fail('clipboard invoked an accessor'); },
  });
  const cyclic = { value: null };
  cyclic.value = cyclic;
  for (const content of [undefined, NaN, Infinity, 2n, new Date(), sparse, accessors, cyclic]) {
    assert.throws(() => serializeClipboard([{ ...note, content }]), TypeError);
  }
  assert.throws(() => serializeClipboard([]), TypeError);
  assert.throws(() => serializeClipboard([note, note]), /duplicate block id/);
  assert.throws(() => serializeClipboard([{ ...note, type: 'section', blocks: [title] }]), TypeError);
});

const rawBlocks = (list) => `{"kind":"agility-clipboard","version":1,"blocks":[${list}]}`;

test('parser rejects malformed and ambiguous input before producing any blocks', () => {
  const block = (addition) => rawBlocks(`{"id":"note","type":"paragraph",${addition}}`);
  const cases = [
    null, '', '{', 'null', '[]', '{}',
    wire.replace('"agility-clipboard"', '"other"'),
    wire.replace('"version":1', '"version":2'),
    wire.replace('"version":1', '"version":1,"extra":true'),
    wire.replace('"version":1', '"version":1,"version":1'),
    rawBlocks(''), rawBlocks('null'), rawBlocks('{"id":"  ","type":"paragraph"}'),
    rawBlocks('{"type":"paragraph"}'), rawBlocks('{"id":"note"}'), rawBlocks('{"id":"note","type":" "}'),
    rawBlocks('{"id":"note","type":"section"}'),
    block('"blocks":{}'), block('"blocks":[{"id":"note","type":"paragraph"}]'),
    block('"binding":null'), block('"binding":{}'), block('"binding":{"field":"page.__proto__"}'),
    block('"binding":{"field":"page.title","mode":"invalid"}'),
    block('"binding":{"field":"page.title","fallback":false}'),
    block('"binding":{"field":"page.title","extra":true}'),
    block('"content":{"value":1,"va\\u006Cue":2}'),
    block('"content":{"__proto__":{"value":1}}'),
    block('"content":{"constructor":{"prototype":{"value":1}}}'),
    block('"content":1e999'),
  ];
  for (const raw of cases) assert.throws(() => parseClipboard(raw), TypeError, String(raw));
});

test('paste preserves bindings and supports explicit path remapping through the destination schema', () => {
  const preserved = normalizePaste(wire, { schema }).blocks[0];
  assert.deepEqual(preserved.binding, title.binding);
  const fieldMap = { 'page.title': 'article.title', 'article.title': 'page.count' };
  const remapped = normalizePaste(wire, { schema, fieldMap }).blocks[0];
  assert.deepEqual(remapped.binding, { ...title.binding, field: 'article.title' });
  assert.equal(normalizePaste(wire).blocks[0].binding.field, 'page.title');
  assert.throws(() => normalizePaste(wire, { schema, fieldMap: { 'page.title': 'page.count' } }), /must fit/);
  assert.throws(() => normalizePaste(wire, { fieldMap: { 'page.title': '__proto__' } }), /destination field path/);
});

/** @param {Paste} paste */
function checkDetach(paste) {
  const schema = { type: 'page', fields: [] };
  assert.throws(() => paste(wire, { schema }), /absent from the schema/);
  const fieldMap = { 'page.title': 'article.missing' };
  const [{ binding, heading, text, content }] = paste(wire, { schema, fieldMap, detachMissing: true }).blocks;
  assert.equal(binding, undefined);
  assert.deepEqual([heading, text, content], Array(3).fill('Fallback title'));
  const withoutFallback = { ...title, binding: { field: 'page.title' } };
  const pasted = paste(serializeClipboard([withoutFallback]), { schema, detachMissing: true }).blocks[0];
  assert.equal(pasted.heading, 'Stored title');
  assert.equal(Object.hasOwn(pasted, 'binding'), false);
  assert.throws(() => paste(wire, { detachMissing: true }), /requires a destination schema/);
}

test('only absent fields can detach, keeping fallback or stored content', () => checkDetach(normalizePaste));

test('paste makes independent block data and validates parsed envelopes passed by callers', () => {
  const envelope = parseClipboard(wire);
  const pasted = normalizePaste(envelope);
  /** @type {typeof note.content} */ (pasted.blocks[1].content).nodes[0].text = 'Edited after paste';
  assert.deepEqual(envelope.blocks[1].content, note.content);
  assert.equal(serializeClipboard(envelope.blocks), wire);
  assert.throws(() => normalizePaste({ ...envelope, blocks: [] }), TypeError);
});

test('paste bounds row arithmetic and rejects invalid Web frame options', () => {
  const last = Number.MAX_SAFE_INTEGER;
  const edge = normalizePaste(wire, { web: { cols: 1, areas: { title: [last, 8, last, -1] } } });
  assert.deepEqual(edge.places[edge.blocks[0].id], { area: [last - 1, 1, last, 2] });
  assert.throws(() => normalizePaste(wire, { web: { cols: 0, areas: {} } }), /column count/);
  assert.throws(() => normalizePaste(wire, { web: { cols: 8, areas: { title: [1, 1, 2.5, 9] } } }), /grid lines/);
});

/** @param {Paste} paste */
function checkFreshIds(paste) {
  const source = serializeClipboard([{ ...note, id: 'paste-1', blocks: [title] }, { ...note, id: 'paste-3' }]);
  const first = paste(source, { existingIds: new Set(['paste-2', 'outside']) });
  const ids = [first.blocks[0].id, first.blocks[0].blocks[0].id, first.blocks[1].id];
  assert.equal(new Set(['paste-1', 'paste-2', 'paste-3', ...ids]).size, 6);
  assert.deepEqual(first, paste(source, { existingIds: ['paste-2', 'outside'] }));
  const second = paste(source, { existingIds: ['paste-2', ...ids] });
  const next = [second.blocks[0].id, second.blocks[0].blocks[0].id, second.blocks[1].id];
  assert.equal(new Set([...ids, ...next]).size, 6);
  assert.equal(first.blocks[0].blocks[0].binding.field, 'page.title');
  assert.deepEqual(first.blocks[1].content, note.content);
}

/** @param {Paste} paste */
function checkWebBounds(paste) {
  const result = paste(wire, { web: { cols: 8, areas: { title: [-4, 12, 0, 25] } } });
  assert.deepEqual(result.places, { [result.blocks[0].id]: { area: [1, 8, 2, 9] } });
  const span = paste(wire, { web: { cols: 8, areas: { note: [4, -2, 200, 25] } } });
  assert.deepEqual(span.places, { [span.blocks[1].id]: { area: [4, 1, 200, 9] } });
}

test('paste regenerates ids for each pasted block and descendant', () => checkFreshIds(normalizePaste));
test('paste returns clamped Web areas under their fresh ids', () => checkWebBounds(normalizePaste));

test('planted paste faults fail the collision, Web bounds and detachment assertions', () => {
  /** @type {Paste} */
  const ignoresOccupiedIds = (payload, options) => normalizePaste(payload, { ...options, existingIds: [] });
  /** @type {Paste} */
  const passesThroughArea = (payload, options) => {
    const result = normalizePaste(payload, options);
    result.places[result.blocks[0].id].area = options.web.areas.title;
    return result;
  };
  /** @type {Paste} */
  const keepsMissingBinding = (payload, options) => {
    if (!options.detachMissing || !options.schema) return normalizePaste(payload, options);
    return normalizePaste(payload, { ...options, detachMissing: false, schema: undefined });
  };
  assert.throws(() => checkDetach(keepsMissingBinding), { name: 'AssertionError' });
  assert.throws(() => checkFreshIds(ignoresOccupiedIds), { name: 'AssertionError' });
  assert.throws(() => checkWebBounds(passesThroughArea), { name: 'AssertionError' });
});

/** @param {(text: string) => unknown} parse */
function checkDuplicateKeys(parse) {
  const duplicate = rawBlocks('{"id":"note","type":"paragraph","content":{"id":1,"id":2}}');
  assert.throws(() => parse(duplicate), /duplicate JSON key/);
}

test('a planted parser that accepts duplicate members fails the ambiguity assertion', () => {
  checkDuplicateKeys(parseClipboard);
  assert.throws(() => checkDuplicateKeys(JSON.parse), { name: 'AssertionError' });
});
