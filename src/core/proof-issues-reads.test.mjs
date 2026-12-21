import { deepEqual, doesNotThrow, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { proofIssueList, proofIssues } from './proof-issues.js';

const fail = (id, measured = 1) => ({ id, status: 'fail', measured });
const blocks = () => [{ id: 'a', type: 'heading', heading: 'Spring list', level: 1 },
  { id: 'b', type: 'heading', heading: 'Harbour notes', level: 3 }];
const skipped = () => [{ law: 'skipped-heading-level', blockId: 'b', widths: [320, 390], level: 3, previous: 1 }];
const clean = () => proofIssueList([fail('skipped-heading-level')], skipped(), blocks());

/** Runs `body` with getters planted on each prototype key, then restores every key exactly as it was.
 * @param {object} proto @param {string[]} keys @param {() => void} body */
function planted(proto, keys, body) {
  const saved = keys.map((key) => Object.getOwnPropertyDescriptor(proto, key));
  let ran = 0;
  try {
    for (const key of keys) {
      Object.defineProperty(proto, key, { configurable: true, get() { ran++; return 'fail'; }, set() { ran++; } });
    }
    body();
  } finally {
    keys.forEach((key, i) => {
      const entry = saved[i];
      if (entry) Object.defineProperty(proto, key, entry);
      else delete proto[/** @type {keyof object} */ (key)];
    });
  }
  return ran;
}

const KEYS = ['id', 'status', 'measured', 'law', 'blockId', 'other', 'widths', 'kind', 'reason', 'page', 'fix', 'level',
  'previous', 'ratio', 'min', 'type', 'alt', 'block', 'name', 'at'];

test('planted Object.prototype getters never run and add nothing', () => {
  const expected = clean();
  /** @type {unknown} */ let got, counted;
  const laws = [{ id: 'x' }, fail('x', 2)];
  const ran = planted(Object.prototype, KEYS, () => {
    got = proofIssueList([fail('skipped-heading-level')], skipped(), blocks());
    counted = proofIssues(laws);
  });
  equal(ran, 0);
  deepEqual(got, expected);
  deepEqual(counted, { failed: [laws[1]], count: 2 });
  ok(!Object.hasOwn(Object.prototype, 'status'));
});

test('a planted Array.prototype index and length change nothing, and are restored', () => {
  const expected = clean();
  const index = Object.getOwnPropertyDescriptor(Array.prototype, '0');
  try {
    Object.defineProperty(Array.prototype, '0', { configurable: true, get() { throw new Error('index read'); } });
    Array.prototype.length = 3;
    deepEqual(proofIssueList([fail('skipped-heading-level')], skipped(), blocks()), expected);
    deepEqual(proofIssues([]).failed.length, 0);
  } finally {
    Array.prototype.length = 0;
    if (index) Object.defineProperty(Array.prototype, '0', index);
    else delete Array.prototype[0];
  }
  equal(Array.prototype.length, 0);
  ok(!Object.hasOwn(Array.prototype, '0'));
});

test('replaced Array and String members are never called', () => {
  const expected = clean();
  /** @type {Record<string, unknown>} */ const A = /** @type {never} */ (Array.prototype);
  /** @type {Record<string, unknown>} */ const S = /** @type {never} */ (String.prototype);
  /** @type {Record<string, unknown>} */ const R = /** @type {never} */ (RegExp.prototype);
  /** @type {[Record<string, unknown>, string][]} */ const members = [[A, 'filter'], [A, 'map'], [A, 'flatMap'],
    [A, 'reduce'], [A, 'join'], [A, 'slice'], [A, 'at'], [S, 'slice'], [S, 'toLowerCase'], [S, 'toUpperCase'],
    [R, 'test']];
  const saved = members.map(([o, k]) => /** @type {const} */ ([o, k, o[k]]));
  try {
    for (const [o, k] of saved) o[k] = () => { throw new Error(`${k} called`); };
    deepEqual(proofIssueList([fail('skipped-heading-level')], skipped(), blocks()), expected);
    equal(proofIssueList([fail('empty-heading')], [{ law: 'empty-heading', widths: [] }], [])[0].text,
      'A heading has no words. Screen readers announce an empty heading.');
  } finally {
    for (const [o, k, v] of saved) o[k] = v;
  }
  equal(Array.prototype.map, saved[1][2]);
});

test('own getters on laws, findings and blocks never run', () => {
  let ran = 0;
  const law = { id: 'skipped-heading-level', get status() { ran++; return 'fail'; }, measured: 1 };
  const finding = { ...skipped()[0], get level() { ran++; return 9; } };
  const block = { id: 'c', get type() { ran++; return 'heading'; } };
  deepEqual(proofIssues([law]), { failed: [], count: 0 });
  doesNotThrow(() => proofIssueList([fail('skipped-heading-level')], [finding], [...blocks(), block]));
  equal(ran, 0);
});

test('an aliased proxy is read once, however often it appears', () => {
  let reads = 0;
  const law = new Proxy(fail('skipped-heading-level'), {
    ownKeys(target) { reads++; return Reflect.ownKeys(target); },
  });
  const { count } = proofIssues([law, law, law]);
  equal(count, 3);
  equal(reads, 1);
});

test('a huge empty length or a length that hides an item is refused at once', () => {
  let items = 0;
  const huge = new Proxy([], {
    getOwnPropertyDescriptor(target, key) {
      if (key === 'length') return { value: 0xffffffff, writable: true, enumerable: false, configurable: false };
      items++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const started = Date.now();
  deepEqual(proofIssues(huge), { failed: [], count: 0 });
  deepEqual(proofIssueList(huge, huge, huge), []);
  ok(Date.now() - started < 1000);
  equal(items, 0);
  const lying = new Proxy([fail('overlap'), fail('contrast')], {
    getOwnPropertyDescriptor(target, key) {
      return key === 'length' ? { value: 1, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  deepEqual(proofIssues(lying), { failed: [], count: 0 });
});

test('throwing and revoked proxies read as no data, not a raw TypeError', () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  doesNotThrow(() => proofIssues(proxy));
  deepEqual(proofIssues([proxy, throwing]), { failed: [], count: 0 });
  deepEqual(proofIssueList([fail('overlap')], proxy, proxy, proxy),
    [{ text: 'Two blocks overlap. One hides part of the other.', name: '' }]);
  deepEqual(proofIssueList([fail('overlap')], [throwing], /** @type {never} */ ([throwing])),
    [{ text: 'Two blocks overlap. One hides part of the other.', name: '' }]);
});

test('objects with no prototype are never turned into text', () => {
  const bare = Object.create(null);
  const finding = { law: 'skipped-heading-level', blockId: 'b', widths: [bare, 320], level: bare, previous: 1 };
  const [row] = proofIssueList([fail('skipped-heading-level')], [finding], blocks());
  equal(row.text, 'Heading “Harbour notes” skips from level 1 to undefined. '
    + 'Readers using headings to navigate lose a level.');
  doesNotThrow(() => proofIssueList([fail('clipped-text')], [{ law: 'clipped-text', blockId: 'x', widths: [] }],
    [{ id: 'x', type: bare }]));
});

test('a large-text kind is looked up in its own table only', () => {
  const [row] = proofIssueList([fail('large-text')], [{ law: 'large-text', blockId: 'b', kind: 'toString',
    widths: [1544] }], blocks());
  equal(row.text, 'The page couldn’t be measured at 200 % text, 1544 px wide, so the check can’t vouch for it. '
    + 'Check the page again.');
});

test('valid input reads as before', () => {
  deepEqual(proofIssues([fail('overlap', 2), { id: 'contrast', status: 'pass', measured: 4 }, null, 'x']),
    { failed: [fail('overlap', 2)], count: 2 });
  deepEqual(clean(), [{ text: 'Heading “Harbour notes” skips from level 1 to 3. '
    + 'Readers using headings to navigate lose a level.', blockId: 'b', name: 'Harbour notes', type: 'heading',
  fix: 'level' }]);
  const wide = [{ law: 'horizontal-scroll', widths: [320, 390, 768] }];
  equal(proofIssueList([fail('horizontal-scroll')], wide, [])[0].text,
    'The page scrolls sideways at 320, 390 and 768 px wide. Readers have to pan to read it.');
});

test('a list with an index at or past its length is refused, not read with a hole', () => {
  const law = fail('overlap', 2);
  const gapped = new Proxy([law, law], {
    ownKeys: () => ['0', '2', 'length'],
    getOwnPropertyDescriptor(target, key) {
      if (key === '2') return { value: law, writable: true, enumerable: true, configurable: true };
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  deepEqual(proofIssues(gapped), { failed: [], count: 0 });
  deepEqual(proofIssueList(gapped, [], []), []);
});

test('a nested binding is read once, and the helpers see only a copy', () => {
  let reads = 0;
  const binding = new Proxy({ field: 'title', mode: 'text' }, {
    ownKeys(target) { reads++; return Reflect.ownKeys(target); },
  });
  const block = { id: 'b', type: 'heading', heading: 'Harbour notes', level: 3, binding };
  const rows = proofIssueList([fail('skipped-heading-level')], skipped(), [block, block],
    [{ name: 'title', title: 'Title' }]);
  equal(rows.length, 1);
  equal(reads, 1);
});

test('a revoked proxy among a block’s cards reads as no card, not a raw TypeError', () => {
  const { proxy, revoke } = Proxy.revocable({ title: 'Gone' }, {});
  revoke();
  const cards = { id: 'c', type: 'cards', items: [proxy, { title: 'Ferry times' }] };
  const findings = [{ law: 'overlap', blockId: 'c', widths: [] }];
  /** @type {unknown} */ let rows;
  doesNotThrow(() => { rows = proofIssueList([fail('overlap')], findings, [cards]); });
  equal(/** @type {{ text: string }[]} */ (rows).length, 1);
  const items = new Proxy([], { ownKeys() { throw new TypeError('trap'); } });
  doesNotThrow(() => proofIssueList([fail('overlap')], findings, [{ ...cards, items }]));
});
