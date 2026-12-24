// What a field says is kept as plain data, however the list an app has made is put together.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { docFields } from './doc-fields.js';

const field = (more = {}, name = 'a') => /** @type {any} */ ({ name, title: 'A', type: 'text', ...more });
const read = (...list) => docFields(list, null);

/** Runs `code` in a process of its own: a time limit can't stop one that never lets go. */
function within(code, ms = 10_000) {
  const from = JSON.stringify(new URL('./doc-fields.js', import.meta.url).href);
  const { status, signal, stdout, stderr } = spawnSync(process.execPath, ['--max-old-space-size=512',
    '--input-type=module', '-e', `import { docFields } from ${from};
const field = (name, more) => ({ name, title: 'A', type: 'text', ...more });
${code}`], { encoding: 'utf8', timeout: ms });
  assert.deepEqual([status, signal], [0, null], `it didn’t end in ${ms} ms: ${stderr.slice(0, 300)}`);
  return JSON.parse(stdout);
}

test('a list that points back to itself is read at once, and only the way back is left out', () => {
  const [two, many] = [2, 500].map((count) => within(`
    const group = { title: 'Search' };
    const make = (_, i) => field('f' + i, { group, required: true, size: { rows: 3 } });
    group.fields = Array.from({ length: ${count} }, make);
    console.log(JSON.stringify(docFields(group.fields, null)));`));
  assert.deepEqual(two, ['f0', 'f1'].map((name) => field({ required: true, size: { rows: 3 } }, name)));
  assert.equal(many.length, 500);
  assert.deepEqual(many[499], field({ required: true, size: { rows: 3 } }, 'f499'));
});

test('a value that is used many times over has an end too', () => {
  const list = within(`
    let shared = { end: true };
    for (let i = 0; i < 60; i++) shared = { one: shared, two: shared };
    console.log(JSON.stringify(docFields(Array.from({ length: 500 }, (_, i) => field('f' + i, { shared })), null)));`);
  assert.deepEqual(list[0], field({}, 'f0'), 'too much to save: left out whole, never in part');
});

test('a value shared level by level is read once', () => {
  let reads = 0, shared = /** @type {any} */ ({ end: true });
  for (let i = 0; i < 16; i++) {
    const both = { one: shared, two: shared };
    shared = new Proxy(both, { ownKeys(target) { reads++; return Reflect.ownKeys(target); } });
  }
  let [{ shared: end }] = /** @type {any[]} */ (read(field({ shared })));
  while (end.one) end = end.two;
  assert.deepEqual(end, { end: true }, '131 071 values when they are saved, and they still fit');
  assert.equal(reads, 16);
});

test('a key too large to keep takes nothing from the others, and a mark on a field always has room', () => {
  const many = (count) => Array.from({ length: count }, (_, i) => i);
  const marks = { readOnly: true, required: true, hint: 'Short', options: { rows: 3 } };
  const list = read(field({ many: many(250_001), ...marks }), field(marks, 'b'));
  assert.deepEqual(list, [field(marks), field(marks, 'b')]);
  const full = field({ many: many(249_999) }), [first, second] = read(full, field(marks, 'b'));
  assert.deepEqual(first, full, 'as much as a page can have');
  const { options, ...plain } = marks;
  assert.deepEqual(second, field(plain, 'b'), 'no room for more than plain values');
});

test('a list with a far-off item is left out: saved, it would have no end', () => {
  const far = [1];
  far[4_000_000_000] = 2;
  assert.deepEqual(read(field({ far, required: true })), [field({ required: true })]);
});

test('a date is kept as text, as in a saved page', () => {
  const more = { from: new Date(0), options: { days: [new Date(864e5)], never: new Date(NaN) } };
  assert.deepEqual(read(field(more)), JSON.parse(JSON.stringify([field(more)])));
});

test('a value used in several places is kept in each of them', () => {
  const size = { rows: 3, of: ['one', null] }, options = { size, again: size, list: [size, size] };
  const list = [field({ size, options }), field({ size }, 'b')];
  assert.deepEqual(read(...list), list);
});

test('only plain data is kept: no function, no class’s own object and no whole number JSON can’t hold', () => {
  class Rule { when = () => true; }
  const more = { when: () => true, rule: new Rule(), map: new Map([['a', () => 1]]), later: Promise.resolve(1),
    big: 10n, none: undefined, endless: Infinity, [Symbol('mark')]: 1 };
  const list = read(field({ ...more, required: true, options: { ...more, rows: 2, list: [1, () => 2, 3n, 'four'] } }));
  assert.deepEqual(list, [field({ required: true, options: { rows: 2, list: [1, null, null, 'four'] } })]);
  assert.deepEqual(structuredClone(list), JSON.parse(JSON.stringify(list)));
  const bare = Object.assign(Object.create(null), { rows: 2 });
  assert.deepEqual(read(field({ options: bare })), [field({ options: { rows: 2 } })], 'an object without a prototype');
});
