// Two clients that both set site styles merge to one passing declaration through the session's mergeTraces: the
// later stamp wins, the replaced declaration comes back as a restore that applies, and a failing declaration or a
// restore-site-styles op (which only Undo sends) in a trace is refused. It lives here, not in src/, because it spells
// out colours. Fixtures are synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession } from '../src/core/session.js';

/** @typedef {import('../src/history/trace-merge.js').StampedOp} StampedOp */
/** @typedef {ReturnType<typeof createSession>} Session */

/** @returns {Parameters<typeof createSession>[0]} */
const draft = () => ({
  _rev: 'r0', type: 'page', title: 'Two hands',
  sections: [{
    id: 's1', type: 'section', blocks: [{ id: 'h1', type: 'heading', heading: 'Hi' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 12, ref: true } }, relations: [],
    },
  }],
});
/** @returns {Parameters<typeof createSession>[1]} */
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });

/** Applies each op on a fresh session and returns its stamped trace. @param {string} name @param {any[]} ops
 * @param {number[]} lamports */
function trace(name, ops, lamports) {
  const session = createSession(draft(), schema());
  return ops.map((op, k) => {
    assert.equal(session.applyUserOp(op, { ifRev: session.getSnapshot().rev, rev: `${name}${k}` }).ok, true);
    return { clientId: name, seq: k + 1, lamport: lamports[k], op };
  });
}

/** Merges both ways and checks one draft; returns the merged session and the report. */
function merge(/** @type {StampedOp[]} */ ta, /** @type {StampedOp[]} */ tb) {
  const [left, right] = [createSession(draft(), schema()), createSession(draft(), schema())];
  const report = left.mergeTraces([ta, tb], { baseRev: 'r0', ifRev: 'r0', rev: 'm1' });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.deepEqual(right.mergeTraces([tb, ta], { baseRev: 'r0', ifRev: 'r0', rev: 'm1' }), report);
  assert.equal(JSON.stringify(left.getSnapshot().doc), JSON.stringify(right.getSnapshot().doc));
  return { session: left, report };
}

test('concurrent site styles converge, the replaced one restores, and a refused or restore-only op is refused', () => {
  const text = { kind: 'normal', light: { fg: '#0a0a0a', bg: '#ffffff' }, dark: { fg: '#ffffff', bg: '#0a0a0a' } };
  const ui = (/** @type {string} */ fg) => ({ kind: 'ui', light: { fg, bg: '#ffffff' }, dark: text.dark });
  const site = (/** @type {string} */ fg) => ({ skins: [{ pairs: [text, ui(fg)] }] });
  const styles = (/** @type {string} */ fg) => ({ op: 'set-site-styles', section: 's1', siteStyles: site(fg) });
  const ta = trace('a', [styles('#949494')], [1]);
  const tb = trace('b', [styles('#808080')], [2]);
  const bad = [styles('#959595'), { op: 'restore-site-styles', section: 's1', siteStyles: site('#959595') }]
    .map((op, k) => ({ clientId: 'b', seq: 2 + k, lamport: 3 + k, op }));
  const { session, report } = merge(ta, [...tb, ...bad]);
  /** The site styles a session stores, alone or after one op. @param {Session} from @param {any} [op] */
  const stored = (from, op) => {
    if (op) assert.equal(from.applyUserOp(op, { ifRev: 'r0', rev: 'one' }).ok, true);
    return from.getSnapshot().doc.sections[0].siteStyles;
  };
  assert.deepEqual(stored(session), stored(createSession(draft(), schema()), tb[0].op));
  assert.deepEqual(report.rejected.map(({ code }) => code), ['site-styles', 'unsupported-op']);
  assert.equal(report.restores.length, 1);
  const copy = createSession(session.getSnapshot().doc, schema());
  assert.deepEqual(copy.applyUserOp(report.restores[0].restoreOp, { ifRev: 'm1', rev: 'back' }), { ok: true });
  assert.deepEqual(stored(copy), stored(createSession(draft(), schema()), ta[0].op));
});
