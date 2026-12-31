// The page can't be drawn after a step: the step still goes to whoever saves it, once, and the host is told to say so.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { createController } from './controller.js';
import { drawFailed, STALE } from './host-local.js';

const STEP = /** @type {any} */ ({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } });
const NEXT = /** @type {any} */ ({ op: 'patch-block', id: 'h1', set: { heading: 'Mine too' } });

/** @param {import('node:test').TestContext} t */
function broken(t) {
  const { sent, errors, said, reported } = /** @type {Record<string, any[]>} */ (
    { sent: [], errors: [], said: [], reported: [] });
  const state = { draws: true, bar: true };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'reportError');
  Object.defineProperty(globalThis, 'reportError', { configurable: true, value: (/** @type {any} */ error) =>
    reported.push(error.message) });
  t.after(() => had ? Object.defineProperty(globalThis, 'reportError', had)
    : Reflect.deleteProperty(globalThis, 'reportError'));
  const ctrl = createController({
    getFrame: () => 'wide', isReadOnly: () => false, onSyncSelection() {}, onFocusSelected() {},
    onRender() { if (!state.draws) throw new Error('not drawn'); },
    onSyncChrome() { if (!state.bar) throw new Error('no bar'); },
    onSay(text, how) { if (how?.stale) said.push(text); },
    onEmit(name, detail) { if (name === 'ops') sent.push(detail); if (name === 'error') errors.push(detail); },
  });
  ctrl.setSection(createM1Page());
  const heading = () => ctrl.section?.blocks.find(({ id }) => id === 'h1')?.heading;
  return { ctrl, state, sent, errors, said, reported, heading };
}

test('a step, Undo and Redo are each sent once, and the next step goes in as before', (t) => {
  const { ctrl, state, sent, errors, said, reported, heading } = broken(t);
  state.draws = false;
  assert.equal(ctrl.apply(STEP, 'Edited'), true);
  assert.deepEqual([sent.length, heading()], [1, 'Mine']);
  assert.equal(ctrl.undo(), true);
  assert.deepEqual([sent.length, sent[1].history, heading()], [2, 'undo', 'Welcome']);
  assert.equal(ctrl.redo(), true);
  assert.deepEqual([sent.length, sent[2].history, heading()], [3, 'redo', 'Mine']);
  assert.deepEqual(said, [STALE, STALE, STALE]);
  assert.deepEqual(reported, ['not drawn', 'not drawn', 'not drawn'], 'the error is not hidden');
  state.draws = true;
  assert.equal(ctrl.apply(NEXT, 'Edited'), true);
  assert.deepEqual([sent.length, heading(), said.length, errors], [4, 'Mine too', 3, []]);
});

test('a late yes is sent, a late no gives its reason, and neither leaves the editor waiting', async (t) => {
  const { ctrl, state, sent, errors, said, heading } = broken(t);
  state.draws = false;
  ctrl.accept = async () => ({ rev: '2' });
  ctrl.apply(STEP, 'Edited');
  await setImmediate();
  assert.deepEqual([sent.length, heading(), ctrl.busy()], [1, 'Mine', false]);
  ctrl.accept = async () => { throw new Error('No room'); };
  ctrl.apply(NEXT, 'Edited');
  await setImmediate();
  assert.deepEqual([sent.length, heading(), ctrl.busy()], [1, 'Mine', false]);
  assert.deepEqual(errors.map(({ message }) => message), ['No room']);
  assert.deepEqual(said, [STALE, STALE]);
});

test('the step is sent and the author told also when it is the bar that fails', (t) => {
  const { ctrl, state, sent, said } = broken(t);
  t.mock.method(console, 'error', () => {});
  state.draws = state.bar = false;
  assert.equal(ctrl.apply(STEP, 'Edited'), true);
  assert.deepEqual([sent.length, said], [1, [STALE]]);
});

test('the error goes to the console where nothing else takes it', (t) => {
  broken(t);
  Reflect.deleteProperty(globalThis, 'reportError');
  const { mock } = t.mock.method(console, 'error', () => {});
  drawFailed(new Error('not drawn'));
  assert.deepEqual(mock.calls.map(({ arguments: [error] }) => error.message), ['not drawn']);
});

test('a page that can’t be drawn as it is opened is still refused', (t) => {
  const { ctrl, state } = broken(t);
  state.draws = false;
  assert.throws(() => ctrl.setSection(createM1Page()), { message: 'not drawn' });
});
