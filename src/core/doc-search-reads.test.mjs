import assert from 'node:assert/strict';
import test from 'node:test';
import { OpRefused } from '../ops/place.js';
import { applyReplaceOp, planReplaceAll, searchBlocks } from './doc-search.js';

/** @typedef {Record<PropertyKey, unknown>} Rec */

const refuse = (code = 'search-data') => (/** @type {unknown} */ error) =>
  error instanceof OpRefused && /** @type {OpRefused} */ (error).code === code;

function plain() {
  return { blocks: [
    { id: 'p', type: 'paragraph', text: 'Trail trailhead' },
    { id: 'q', type: 'paragraph', text: 'Quiet', caption: 'A trail' },
  ] };
}

/** @returns {import('./doc-search.js').BoundTree} */
function boundDoc() {
  return /** @type {import('./doc-search.js').BoundTree} */ (/** @type {unknown} */ ({
    section: { id: 'section', blocks: [
      { id: 'h', type: 'heading', heading: 'Stored', binding: { field: 'hero.title' } },
      { id: 'p', type: 'paragraph', text: 'Trail notes' },
    ] },
    doc: { _rev: '3', hero: { title: 'Trail head' } },
    schema: { type: 'page', fields: [{ name: 'hero.title', type: 'string', title: 'Heading' }] },
  }));
}

/** Runs `body` with `key` planted on `proto` as a getter and a setter that count, then takes them away.
 * @param {object} proto @param {PropertyKey} key @param {() => void} body */
function planted(proto, key, body) {
  let touched = 0;
  Object.defineProperty(proto, key, { configurable: true,
    get() { touched++; return 'planted'; }, set() { touched++; } });
  try { body(); } finally { delete /** @type {Rec} */ (proto)[key]; }
  return touched;
}

test('a getter on a block, a symbol key or a non-enumerable key is refused and never runs', () => {
  let ran = 0;
  const get = () => { ran++; return 'Trail'; };
  const visible = plain(), symbol = plain(), hidden = plain();
  Object.defineProperty(visible.blocks[0], 'title', { get, enumerable: true });
  Object.defineProperty(symbol.blocks[0], Symbol('note'), { get, enumerable: true });
  Object.defineProperty(hidden.blocks[0], 'note', { get, enumerable: false });
  for (const doc of [visible, symbol, hidden]) {
    assert.throws(() => searchBlocks(doc, 'trail'), refuse());
    assert.throws(() => planReplaceAll(doc, 'trail', 'Path'), refuse());
  }
  assert.equal(ran, 0);
});

test('cycles through a symbol or a non-enumerable key are refused, as is a top-level cyclic list', () => {
  const viaSymbol = plain(), viaHidden = plain();
  /** @type {Rec} */ (viaSymbol.blocks[1])[Symbol('loop')] = viaSymbol;
  Object.defineProperty(viaHidden.blocks[1], 'loop', { value: viaHidden, enumerable: false });
  const list = /** @type {unknown[]} */ ([]);
  list.push(list);
  for (const doc of [viaSymbol, viaHidden]) assert.throws(() => searchBlocks(doc, 'trail'), refuse());
  assert.throws(() => searchBlocks(/** @type {never} */ (list), 'trail'), refuse());
  assert.throws(() => searchBlocks(plain(), /** @type {never} */ (list)), refuse());
});

test('functions, callable proxies and proxies that throw are refused as data', () => {
  const callable = new Proxy(() => {}, {});
  let traps = 0;
  const throwing = new Proxy({}, { ownKeys() { traps++; throw new Error('trap'); } });
  for (const bad of [() => 'trail', callable, throwing]) {
    const doc = plain();
    /** @type {Rec} */ (doc.blocks[0]).extra = bad;
    assert.throws(() => searchBlocks(doc, 'trail'), refuse());
    assert.throws(() => planReplaceAll(plain(), 'trail', 'Path', /** @type {never} */ (bad)), refuse());
  }
  assert.throws(() => applyReplaceOp(plain(), /** @type {never} */ (callable)), refuse());
  assert.equal(traps, 2);
});

test('a lying, sparse or extra-keyed list is refused before any item is read', () => {
  let read = 0;
  const item = { get id() { read++; return 'p'; } };
  const lying = new Proxy([item], { ownKeys: () => ['0', '1', 'length'] });
  const sparse = plain();
  sparse.blocks.length = 3;
  const extra = plain();
  /** @type {Rec} */ (/** @type {unknown} */ (extra.blocks)).note = 'more';
  assert.throws(() => searchBlocks({ blocks: /** @type {never} */ (lying) }, 'trail'), refuse());
  assert.throws(() => searchBlocks(sparse, 'trail'), refuse());
  assert.throws(() => searchBlocks(extra, 'trail'), refuse());
  assert.equal(read, 0);
});

test('a planted Object.prototype or Array.prototype key never runs, and the search still answers', () => {
  const expected = searchBlocks(boundDoc(), 'trail');
  const missing = () => applyReplaceOp(plain(), { op: 'patch-block', id: 'none', patch: {} });
  // Each run is made while the key is planted; assert runs after, as it reads prototypes of its own.
  const runs = () => {
    const found = searchBlocks(boundDoc(), 'trail');
    // A bound write runs applyBindingOp, whose own reads are ops/binding.js's; the plan here is unbound.
    const planned = planReplaceAll(plain(), 'trail', 'Path').ok;
    let refusal = false;
    try { missing(); } catch (error) { refusal = refuse('block')(error); }
    return [found, planned, refusal];
  };
  for (const key of ['section', 'role', 'type', 'binding', 'field', 'text', 'caption', 'readonly', '_rev',
    'failClosed', 'wholeWord', 'fieldKey', 'code', 'findings', 'name']) {
    let got;
    assert.equal(planted(Object.prototype, key, () => { got = runs(); }), 0, key);
    assert.deepEqual(got, [expected, true, true], key);
  }
  for (const key of ['0', '1', 'constructor']) {
    let got;
    assert.equal(planted(Array.prototype, key, () => { got = runs(); }), 0, key);
    assert.deepEqual(got, [expected, true, true], key);
  }
});

test('built-ins replaced after load decide nothing', () => {
  const query = { text: 'trail', wholeWord: true };
  const expected = [searchBlocks(plain(), query), planReplaceAll(plain(), 'trail', 'Path'),
    applyReplaceOp(plain(), { op: 'patch-block', id: 'q', patch: { caption: 'A path' } })];
  /** @type {[object, PropertyKey][]} */ const targets = [
    [RegExp.prototype, 'exec'], [RegExp.prototype, Symbol.matchAll], [String.prototype, 'slice'],
    [String.prototype, 'replace'], [Array.prototype, 'push'], [Array.prototype, 'map'],
    [Array.prototype, 'flatMap'], [Array.prototype, 'filter'], [Array.prototype, 'entries'],
    [Array.prototype, 'slice'], [Array.prototype, 'join'], [Array.prototype, 'includes'],
    [Array.prototype, Symbol.iterator], [Map.prototype, 'get'], [Map.prototype, 'has'], [Map.prototype, 'set'],
    [Object, 'keys'], [Object, 'hasOwn'], [Object, 'fromEntries'], [Reflect, 'ownKeys'], [globalThis, 'RegExp'],
    [globalThis, 'TypeError'], [globalThis, 'structuredClone'],
  ];
  /** @type {[object, PropertyKey, PropertyDescriptor][]} */
  const saved = targets.map(([owner, key]) => [owner, key, Object.getOwnPropertyDescriptor(owner, key)]);
  const boom = () => { throw new Error('tampered'); };
  let got;
  try {
    // Indexed loops with no destructuring: the test's own loops must not lean on what they replace.
    for (let i = 0; i < saved.length; i++) {
      Object.defineProperty(saved[i][0], saved[i][1], { value: boom, configurable: true });
    }
    got = [searchBlocks(plain(), query), planReplaceAll(plain(), 'trail', 'Path'),
      applyReplaceOp(plain(), { op: 'patch-block', id: 'q', patch: { caption: 'A path' } })];
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) Object.defineProperty(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.deepEqual(got, expected);
});

test('the replaced document keeps the caller\'s untouched blocks and fields', () => {
  const doc = boundDoc();
  const plan = planReplaceAll(doc, 'trail', 'Path');
  assert.ok(plan.ok);
  const patch = plan.batch.ops.find((op) => op.op === 'patch-block');
  const result = applyReplaceOp(doc, patch);
  assert.equal(result.section.section.blocks[0], doc.section.blocks[0]);
  assert.equal(result.section.schema, doc.schema);
  assert.equal(result.section.doc, doc.doc);
  assert.equal(result.section.section.blocks[1].text, 'Path notes');
  const set = plan.batch.ops.find((op) => op.op === 'set-bound-value');
  const bound = applyReplaceOp(doc, set);
  assert.equal(bound.section.section, doc.section);
  assert.equal(/** @type {Rec} */ (bound.section.doc.hero).title, 'Path head');
});

test('only enumerable role and fieldKey filter, as a spread of the query did; text and options count either way',
  () => {
  /** @param {Rec} slots @param {string[]} hidden */
  const query = (slots, hidden) => {
    /** @type {Rec} */ const q = {};
    for (const key of Object.keys(slots)) {
      Object.defineProperty(q, key, { value: slots[key], enumerable: !hidden.includes(key), writable: true });
    }
    return /** @type {never} */ (q);
  };
  const doc = plain();
  const all = searchBlocks(doc, 'trail');
  assert.equal(all.length, 3);
  assert.deepEqual(searchBlocks(doc, query({ text: 'trail', role: 'heading' }, ['role'])), all);
  assert.deepEqual(searchBlocks(doc, query({ text: 'trail', role: 'heading' }, [])), []);
  assert.deepEqual(planReplaceAll(doc, query({ text: 'trail', role: 'heading' }, ['role']), 'Path'),
    planReplaceAll(doc, 'trail', 'Path'));
  const linked = boundDoc();
  assert.deepEqual(searchBlocks(linked, query({ text: 'trail', fieldKey: 'none' }, ['fieldKey'])),
    searchBlocks(linked, 'trail'));
  assert.deepEqual(searchBlocks(linked, query({ text: 'trail', fieldKey: 'none' }, [])), []);
  assert.deepEqual(searchBlocks(doc, query({ text: 'trail' }, ['text'])), all);
  assert.deepEqual(searchBlocks(doc, query({ text: 'trail', wholeWord: true }, ['wholeWord'])),
    searchBlocks(doc, { text: 'trail', wholeWord: true }));
});
