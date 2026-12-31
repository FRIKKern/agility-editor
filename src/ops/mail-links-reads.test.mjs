import assert from 'node:assert/strict';
import test from 'node:test';
import { anchorFallback as fallback, anchorTargets as targetsOf, mailPageTopSectionId as topOf, pageAddress,
  rowAnchor as anchorOf } from './mail-links.js';

// Runtime input goes through the boundary even when it fails the declared types.
const anchorTargets = (/** @type {unknown} */ nodes) => targetsOf(/** @type {any} */ (nodes));
const mailPageTopSectionId = (/** @type {unknown} */ nodes, /** @type {any} */ id) =>
  topOf(/** @type {any} */ (nodes), id);
const rowAnchor = (/** @type {unknown} */ c, /** @type {unknown} */ row) =>
  anchorOf(/** @type {any} */ (c), /** @type {any} */ (row));
const anchorFallback = (/** @type {unknown} */ href, /** @type {string} */ label, /** @type {unknown} */ row) =>
  fallback(href, label, /** @type {any} */ (row));
const revoked = (/** @type {object} */ target) => {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
};
const node = (/** @type {unknown} */ anchor) => ({ content: { anchor } });
/** @param {unknown[]} notes */
const row = (notes, targets = new Map([['a', 2], ['b', 1]])) =>
  ({ targets, note: (/** @type {unknown} */ r) => notes.push(r) });

test('valid nodes and rows give the same anchors, targets, fallbacks and addresses as before', () => {
  const nodes = [node('a'), node({ slug: 'a' }), node('b'), { content: {} }, null, node('bad slug')];
  assert.deepEqual([...anchorTargets(nodes)], [['a', 2], ['b', 1]]);
  assert.equal(mailPageTopSectionId(nodes, 'b'), undefined);
  assert.equal(mailPageTopSectionId(nodes, 's'), 's');
  /** @type {unknown[]} */ const notes = [];
  assert.equal(rowAnchor({ anchor: 'b' }, row(notes)), ' id="b"');
  assert.equal(rowAnchor({ anchor: { slug: 'a' } }, row(notes)), '');
  assert.equal(rowAnchor({ anchor: 'a' }, {}), ' id="a"');
  assert.equal(anchorFallback('#b', 'B', row(notes)), false);
  assert.equal(anchorFallback('#a', 'A', row(notes)), true);
  assert.equal(anchorFallback('#c', 'C', row(notes)), true);
  assert.equal(anchorFallback('#c', 'C', {}), false);
  assert.deepEqual(notes, [{ kind: 'duplicate-anchor', slug: 'a' },
    { kind: 'ambiguous-anchor', href: '#a', label: 'A' }, { kind: 'broken-anchor', href: '#c', label: 'C' }]);
  assert.equal(pageAddress('/x', 'https://site.test/a/'), 'https://site.test/x');
  assert.equal(pageAddress('/x', 'http://site.test/'), '');
});

test('a revoked note is no note, and never throws', () => {
  const note = revoked(() => {});
  assert.equal(rowAnchor({ anchor: 'a' }, { targets: new Map([['a', 2]]), note }), '');
  assert.equal(anchorFallback('#a', 'A', { targets: new Map([['a', 2]]), note }), true);
});
