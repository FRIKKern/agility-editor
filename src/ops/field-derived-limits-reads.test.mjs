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

/** A getter, one key that costs one step and is never walked or run. @param {object} target @param {string} key */
const getter = (target, key) => Object.defineProperty(target, key,
  { enumerable: true, get() { throw new Error('getter ran'); } });
/** A doc whose `items` list and getters cost exactly `steps`: two per item (its key and its visit), one per getter. */
function costly(steps) {
  const doc = { items: new Array(Math.floor(steps / 2)).fill(0) };
  if (steps % 2) getter(doc, 'odd');
  return doc;
}
/** Counts the items; 31 steps more with bindings omitted, so 31 is the room it needs. */
const counting = (steps, ...rest) => evaluateDerivedFields({ n: { op: 'count', args: [{ field: 'items' }] } },
  costly(steps), ...rest);
/** Whether `run` fits with exactly `room` steps left over for the rest of the call, and not one fewer. */
function exact(run, room) {
  assert.equal(run(MAX_VISITS - room).ok, true, `fits with ${room} steps`);
  assert.equal(run(MAX_VISITS - room + 1).ok, false, `fails with ${room - 1} steps`);
}

test('the budget is exact, belongs to one call, and omitted bindings cost what explicit ones do', () => {
  for (let i = 0; i < 3; i++) exact((steps) => counting(steps), 31);
  assert.equal(codeOf(counting(MAX_VISITS - 30)), 'derived-binding');
  exact((steps) => counting(steps, []), 31);
  exact((steps) => counting(steps, undefined), 31);
  // A binding row: a key and a walk visit in its list, the item, two visits, three keys, three walks and three slots.
  const row = { surface: 'web', blockId: 'b', field: 'n' };
  exact((steps) => counting(steps, [row]), 44);
  // An explicit undefined slot costs its key and its walk visit like any other.
  exact((steps) => counting(steps, [{ ...row, extra: undefined }]), 46);
});

test('every plan comparison costs a step, the surfaces deciding it or not', () => {
  const row = { surface: 'web', blockId: 'b', field: 'n' };
  // Two rows on one surface: the ranks and then the block IDs are compared.
  exact((steps) => counting(steps, [row, { ...row, blockId: 'c' }]), 59);
  // On two surfaces the ranks decide, and that one comparison is charged too.
  exact((steps) => counting(steps, [row, { ...row, surface: 'tui' }]), 58);
});

test('an omitted doc costs what an explicit empty one does', () => {
  // A concat list costs three steps per item (its key, its walk visit, its read); a getter on the formula one.
  const pad = (steps) => {
    const formula = { op: 'concat', args: new Array(Math.floor(steps / 3)).fill('') };
    for (let k = 0; k < steps % 3; k++) getter(formula, `q${k}`);
    return { n: formula };
  };
  for (const doc of [[], [undefined], [{}], [undefined, undefined], [{}, []]])
    exact((steps) => evaluateDerivedFields(pad(steps), ...doc), 19);
  exact((steps) => evaluateDerivedFields(pad(steps), getter({}, 'x')), 20);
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
  // The leaf is visited one level below the last record.
  assert.deepEqual(at(MAX_DEPTH - 1).values, { a: 'leaf' });
  assert.equal(codeOf(at(MAX_DEPTH)), 'derived-doc');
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

test('an explanation is read within its own budget, its field and an omitted surface charged', () => {
  const result = evaluateDerivedFields({ n: 'x' }, {}, [{ surface: 'web', blockId: 'b', field: 'n' }]);
  /** The result with padding that costs exactly `steps`. */
  const padded = (steps) => {
    const out = { ...result, pad: new Array(Math.floor(steps / 2)).fill(0) };
    if (steps % 2) getter(out, 'odd');
    return out;
  };
  const fits = (...rest) => (steps) => ({ ok: explainDerivedValue(padded(steps), 'n', ...rest) !== undefined });
  exact(fits(), 71);
  exact(fits(undefined), 71);
  // A surface reads each matching row's surface: one step more.
  exact(fits('web'), 72);
  const wide = { ...result, plan: [...result.plan, ...new Array(MAX_VISITS).fill(0)] };
  assert.equal(explainDerivedValue(wide, 'n'), undefined);
  assert.equal(explainDerivedValue(result, 'n').plan.length, 1);
});
