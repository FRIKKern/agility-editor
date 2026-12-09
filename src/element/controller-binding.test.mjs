// Field binding through <bp-agility>'s one history: a host-local set or clear is an editor op, so undo and redo
// restore the block's binding and every step leaves as a { ops, rev } batch like any other edit. The verbs are not
// seam 2 verbs, so a host that sends ops to an acceptor has them refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession } from '../core/session.js';
import { createM1Page } from '../model/m1-page.js';
import { createController } from './controller.js';

function harness(requiresAccept = () => false) {
  /** @type {{ name: string, detail: any }[]} */ const events = [];
  const ctrl = createController({
    getFrame: () => 'wide', isReadOnly: () => false, requiresAccept,
    onRender() {}, onSyncChrome() {}, onSyncSelection() {}, onFocusSelected() {},
    onEmit: (name, detail) => events.push({ name, detail }),
  });
  ctrl.setSection(createM1Page());
  const ops = () => events.filter(({ name }) => name === 'ops').map(({ detail }) => detail.ops);
  const binding = (id) => ctrl.section.blocks.find((block) => block.id === id).binding;
  return { ctrl, events, ops, binding };
}

test('set, reset and clear are single undo steps that restore the previous binding', () => {
  const { ctrl, ops, binding } = harness();
  assert.equal(ctrl.apply({ op: 'set-block-binding', id: 'h1', field: 'title' }), true);
  assert.deepEqual(binding('h1'), { field: 'title' });
  assert.equal(ctrl.apply({ op: 'set-block-binding', id: 'h1', field: 'headline' }), true);
  assert.equal(ctrl.apply({ op: 'clear-block-binding', id: 'h1' }), true);
  assert.equal(binding('h1'), undefined);

  assert.equal(ctrl.undo(), true);
  assert.deepEqual(binding('h1'), { field: 'headline' });
  assert.equal(ctrl.undo(), true);
  assert.deepEqual(binding('h1'), { field: 'title' });
  assert.equal(ctrl.undo(), true);
  assert.equal(binding('h1'), undefined);
  assert.equal(ctrl.canUndo(), false);
  assert.equal(ctrl.redo(), true);
  assert.deepEqual(binding('h1'), { field: 'title' });

  assert.deepEqual(ops().map((batch) => batch.map(({ op, id, field, section, ifRev }) =>
    ({ op, id, field, section, ifRev }))), [
    [{ op: 'set-block-binding', id: 'h1', field: 'title', section: 's1', ifRev: '0' }],
    [{ op: 'set-block-binding', id: 'h1', field: 'headline', section: 's1', ifRev: '1' }],
    [{ op: 'clear-block-binding', id: 'h1', field: undefined, section: 's1', ifRev: '2' }],
    [{ op: 'set-block-binding', id: 'h1', field: 'headline', section: 's1', ifRev: '3' }],
    [{ op: 'set-block-binding', id: 'h1', field: 'title', section: 's1', ifRev: '4' }],
    [{ op: 'clear-block-binding', id: 'h1', field: undefined, section: 's1', ifRev: '5' }],
    [{ op: 'set-block-binding', id: 'h1', field: 'title', section: 's1', ifRev: '6' }],
  ]);
});

test('a refused binding op leaves the section and history alone', () => {
  const { ctrl, events, binding } = harness();
  const before = ctrl.section;
  assert.equal(ctrl.apply({ op: 'clear-block-binding', id: 'h1' }), false);
  assert.equal(ctrl.apply({ op: 'set-block-binding', id: 'h1', field: 'not a path' }), false);
  assert.deepEqual(events.filter(({ name }) => name === 'error').map(({ detail }) => detail.code),
    ['binding', 'binding-path']);
  assert.deepEqual(ctrl.section, before);
  assert.equal(binding('h1'), undefined);
  assert.equal(ctrl.canUndo(), false);
});

const codes = (/** @type {{ name: string, detail: any }[]} */ events) =>
  events.filter(({ name }) => name === 'error').map(({ detail }) => detail.code);

test('an acceptor, or a doc-id that needs one, refuses the host-local verbs before anything is sent', () => {
  const set = { op: 'set-block-binding', id: 'h1', field: 'title' };
  const place = { op: 'place', frame: 'wide', id: 'h1', area: [1, 1, 2, 9] };
  const accepted = [];
  const withAccept = harness();
  withAccept.ctrl.accept = (ops) => (accepted.push(ops), { rev: 'server-1' });
  assert.equal(withAccept.ctrl.apply(set), false);
  // One gesture is one batch: a seam 2 op beside a host-local one does not go out alone.
  assert.equal(withAccept.ctrl.apply([place, set]), false);
  const bound = harness(() => true);
  assert.equal(bound.ctrl.apply(set), false);
  for (const [{ ctrl, events, binding }, refusals] of [[withAccept, 2], [bound, 1]]) {
    assert.deepEqual(codes(events), Array(refusals).fill('unsupported-op'));
    assert.equal(binding('h1'), undefined);
    assert.equal(ctrl.canUndo(), false);
    assert.equal(ctrl.rev, '0');
  }
  assert.deepEqual(accepted, []);
});

test('a host-local step taken before an acceptor was set cannot be undone through it', () => {
  const { ctrl, events, binding } = harness();
  assert.equal(ctrl.apply({ op: 'set-block-binding', id: 'h1', field: 'title' }), true);
  const accepted = [];
  ctrl.accept = (ops) => (accepted.push(ops), { rev: 'server-1' });
  assert.equal(ctrl.undo(), false);
  assert.deepEqual(codes(events), ['unsupported-op']);
  assert.deepEqual(binding('h1'), { field: 'title' });
  assert.equal(ctrl.canUndo(), true, 'the step stays in history');
  assert.deepEqual(accepted, []);
  ctrl.accept = null;
  assert.equal(ctrl.undo(), true);
  assert.equal(binding('h1'), undefined);
});

test('the element and core/session.js share no binding verb', () => {
  const draft = { _rev: 'r1', title: 'From the document', sections: [createM1Page()] };
  const schema = { type: 'page', fields: [{ name: 'title', title: 'Title', type: /** @type {const} */ ('string') }] };
  const session = createSession(draft, schema);
  const heading = () => session.getSnapshot().doc.sections[0].blocks.find(({ id }) => id === 'h1');
  const { ctrl, events, binding } = harness();
  const before = ctrl.section.blocks.find(({ id }) => id === 'h1').heading;

  // The session refuses the host-local verbs ...
  for (const [op, rev] of [[{ op: 'set-block-binding', id: 'h1', field: 'title' }, 'r2'],
    [{ op: 'clear-block-binding', id: 'h1' }, 'r3']]) {
    const { ok, reason, code } = session.applyUserOp(op, { ifRev: 'r1', rev });
    assert.deepEqual({ ok, reason, code }, { ok: false, reason: 'invalid-op', code: 'op' });
  }
  // ... and the element refuses the session's verbs.
  assert.equal(ctrl.apply({ op: 'bind-field', id: 'h1', field: 'title' }), false);
  assert.equal(ctrl.apply({ op: 'unbind-field', id: 'h1' }), false);
  assert.deepEqual(codes(events), ['op', 'op']);

  // Why they differ: the session's unbind writes the document value into the block; the element only clears a slot.
  assert.deepEqual(session.applyUserOp({ op: 'bind-field', id: 'h1', field: 'title' }, { ifRev: 'r1', rev: 'r4' }),
    { ok: true });
  assert.deepEqual(session.applyUserOp({ op: 'unbind-field', id: 'h1' }, { ifRev: 'r4', rev: 'r5' }), { ok: true });
  assert.equal(heading().heading, 'From the document');
  assert.equal(ctrl.apply({ op: 'set-block-binding', id: 'h1', field: 'title' }), true);
  assert.equal(ctrl.apply({ op: 'clear-block-binding', id: 'h1' }), true);
  assert.equal(binding('h1'), undefined);
  assert.equal(ctrl.section.blocks.find(({ id }) => id === 'h1').heading, before);
});
