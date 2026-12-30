import { deepEqual, doesNotThrow, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { proofIssueList, proofIssues } from './proof-issues.js';

const fail = (id, measured = 1) => ({ id, status: 'fail', measured });
const blocks = () => [{ id: 'a', type: 'heading', heading: 'Spring list', level: 1 },
  { id: 'b', type: 'heading', heading: 'Harbour notes', level: 3 }];
const skipped = () => [{ law: 'skipped-heading-level', blockId: 'b', widths: [320, 390], level: 3, previous: 1 }];
const clean = () => proofIssueList([fail('skipped-heading-level')], skipped(), blocks());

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
