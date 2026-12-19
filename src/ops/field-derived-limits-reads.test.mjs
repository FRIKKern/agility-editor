import assert from 'node:assert/strict';
import test from 'node:test';
import * as derived from './field-derived.js';
import { derivedReader, MAX_DEPTH, MAX_VISITS } from './field-derived-read.js';

/** The verbs as untyped runtime entry points: these tests hand them what no type allows. */
const evaluateDerivedFields = /** @type {(...args: unknown[]) => ReturnType<typeof derived.evaluateDerivedFields>} */ (
  derived.evaluateDerivedFields);
const explainDerivedValue = /** @type {(...args: unknown[]) => ReturnType<typeof derived.explainDerivedValue>} */ (
  derived.explainDerivedValue);
const codeOf = (result) => result.findings[0]?.code;
/** @param {string} code */
const refused = (code) => (/** @type {{finding?: {code: string}}} */ error) => error.finding?.code === code;

test('each reader step costs one: visits, absent and explicit undefined slots, comparisons', () => {
  const steps = [
    (reader) => reader.view(undefined, 0, 'derived-doc', 'doc'),
    (reader) => reader.at(undefined, 'absent', 'derived-doc', 'doc'),
    (reader, raw) => reader.at(raw, 'blank', 'derived-doc', 'doc'),
    (reader) => reader.compare('a', 'b', 'derived-definitions', 'definitions'),
  ];
  for (const step of steps) {
    const reader = derivedReader();
    // One visit of a record with one key, explicitly undefined: two steps.
    const raw = reader.view({ blank: undefined }, 0, 'derived-doc', 'doc');
    for (let i = 2; i < MAX_VISITS; i++) step(reader, raw);
    assert.throws(() => step(reader, raw),
      (/** @type {{finding?: {code: string}}} */ error) => typeof error.finding?.code === 'string');
  }
});

test('a key list is charged before any descriptor is read', () => {
  let described = 0;
  const keys = Array.from({ length: MAX_VISITS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: () => { described++; return undefined; },
  });
  assert.equal(codeOf(evaluateDerivedFields({ a: '{{w.k0}}' }, { w: wide })), 'derived-doc');
  assert.equal(codeOf(evaluateDerivedFields(wide)), 'derived-definitions');
  assert.equal(described, 0);
});

/** Counts a list of `size` in the doc. Its cost: the list's keys (its items and its length) and 22 steps more. */
const counting = (size, ...rest) => evaluateDerivedFields({ n: { op: 'count', args: [{ field: 'items' }] } },
  { items: new Array(size).fill(0) }, ...rest);

test('the budget is exact, belongs to one call, and omitted bindings cost what explicit ones do', () => {
  const size = MAX_VISITS - 22;
  for (let i = 0; i < 3; i++) assert.equal(counting(size).ok, true);
  assert.equal(codeOf(counting(size + 1)), 'derived-binding');
  for (const bindings of [[], undefined]) {
    assert.equal(counting(size, bindings).ok, true);
    assert.equal(counting(size + 1, bindings).ok, false);
  }
  // A binding row costs nine steps more: one key of its list, the item, its visit, three keys and three slots.
  const row = { surface: 'web', blockId: 'b', field: 'n' };
  assert.equal(counting(size - 9, [row]).ok, true);
  assert.equal(codeOf(counting(size - 8, [row])), 'derived-binding');
  // An explicit undefined slot is a key like any other.
  assert.equal(counting(size - 10, [{ ...row, extra: undefined }]).ok, true);
  assert.equal(counting(size - 9, [{ ...row, extra: undefined }]).ok, false);
});

test('an omitted doc costs what an explicit empty one does', () => {
  // A formula record with padding keys: 15 steps and one per padding key, with doc and bindings omitted.
  const formula = { op: 'concat', args: [''] };
  for (let i = 0; i < MAX_VISITS - 14; i++) formula[`p${i}`] = 0;
  const run = (...rest) => evaluateDerivedFields({ n: formula }, ...rest);
  for (const doc of [undefined, {}]) assert.equal(codeOf(run(doc)), 'derived-binding');
  delete formula.p0;
  for (const doc of [undefined, {}]) {
    assert.deepEqual(run(doc).values, { n: '' });
    assert.deepEqual(run(doc, undefined).values, { n: '' });
    assert.deepEqual(run(doc, []).values, { n: '' });
  }
  assert.equal(codeOf(run({ extra: 1 })), 'derived-binding');
});

/** `levels` records, one inside the next, holding `leaf` at `v.v...v.x`. */
function nest(levels, leaf) {
  /** @type {object} */ let value = { x: leaf };
  for (let i = 0; i < levels; i++) value = { v: value };
  return value;
}
const deep = (levels) => `${'v.'.repeat(levels)}x`;

test('depth is checked on every visit of the doc, a record past MAX_DEPTH refused', () => {
  const at = (levels) => evaluateDerivedFields({ a: `{{${deep(levels)}}}` }, nest(levels, 'leaf'));
  assert.deepEqual(at(MAX_DEPTH).values, { a: 'leaf' });
  assert.equal(codeOf(at(MAX_DEPTH + 1)), 'derived-doc');
  assert.equal(codeOf(at(5000)), 'derived-doc');
  // A path that leaves the doc early reads nothing past it: still missing, not too deep.
  assert.equal(codeOf(evaluateDerivedFields({ a: `{{${deep(MAX_DEPTH + 5)}}}` }, { v: 1 })), 'derived-missing');
});

test('a reader refuses past MAX_DEPTH, the doc a cycle or not', () => {
  const loop = {};
  loop.v = loop;
  const reader = derivedReader();
  assert.ok(reader.view(loop, MAX_DEPTH, 'derived-doc', 'doc'));
  assert.throws(() => reader.view(loop, MAX_DEPTH + 1, 'derived-doc', 'doc'), refused('derived-doc'));
  assert.equal(codeOf(evaluateDerivedFields({ a: `{{${deep(MAX_DEPTH + 1)}}}` }, { v: loop, x: 1 })),
    'derived-doc');
});

test('an explanation is read within its own budget', () => {
  const result = evaluateDerivedFields({ a: 'x' }, {}, [{ surface: 'web', blockId: 'b', field: 'a' }]);
  const wide = { ...result, plan: [...result.plan, ...new Array(MAX_VISITS).fill(0)] };
  assert.equal(explainDerivedValue(wide, 'a'), undefined);
  assert.equal(explainDerivedValue(result, 'a').plan.length, 1);
});
