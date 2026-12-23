import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whenIdle } from './when-idle.js';

/** A window whose idle moments come when the test says so. @param {import('node:test').TestContext} t */
function open(t) {
  t.mock.timers.enable({ apis: ['Date'] });
  /** @type {(() => void)[]} */ let later = [];
  /** @type {Record<string, (event: object) => void>} */ const on = {};
  const me = { held: false, done: 0, on, page: { closest: () => ({}) }, beside: { closest: () => null },
    view: /** @type {any} */ ({ document: { querySelector: () => me.held ? {} : null },
      addEventListener: (/** @type {string} */ type, /** @type {(event: object) => void} */ run) => { on[type] = run; },
      requestIdleCallback: (/** @type {() => void} */ run) => { later.push(run); },
      setTimeout: (/** @type {() => void} */ run) => { later.push(run); } }),
    ask: () => whenIdle(me.view, () => { me.done++; }),
    /** All that has been asked for comes, a few times over. */
    idle() { for (let i = 0; i < 6; i++) for (const run of later.splice(0)) run(); return me.done; },
    wait: (/** @type {number} */ ms) => t.mock.timers.tick(ms) };
  later = [];
  return me;
}

test('what is saved for an idle moment waits while a block is in the hand', async (t) => {
  const me = open(t), over = me.ask();
  me.held = true;
  assert.equal(me.idle(), 0);
  me.held = false;
  assert.equal(me.idle(), 1);
  await over;
});

test('it waits from the press itself, until what was lifted has landed', async (t) => {
  for (const lifts of [true, false]) {
    const me = open(t), before = me.ask();
    me.on.pointerdown({ target: me.page });
    const during = me.ask();
    assert.equal(me.idle(), 0, 'pressed, and nothing is lifted yet');
    me.held = lifts;
    me.on.pointermove({ pointerType: 'mouse', buttons: 1 });
    assert.equal(me.idle(), 0);
    me.held = false;
    me.on.pointerup({});
    assert.equal(me.idle(), 0, 'it glides to its place');
    me.wait(400);
    assert.equal(me.idle(), 2, 'and then both come');
    await Promise.all([before, during]);
    t.mock.timers.reset();
  }
});

test('a press moves the focus, and the blur of what had it does not end the press: the window’s does', async (t) => {
  for (const window of [false, true]) {
    const me = open(t), over = me.ask();
    me.on.pointerdown({ target: me.page });
    me.on.blur({ target: window ? me.view : me.beside });
    me.wait(1000);
    assert.equal(me.idle(), Number(window));
    if (!window) me.on.pointerup({});
    me.wait(400);
    assert.equal(me.idle(), 1);
    await over;
    t.mock.timers.reset();
  }
});

test('a press beside the page, or one whose end never came, holds nothing back', (t) => {
  const me = open(t);
  me.ask();
  me.on.pointerdown({ target: me.beside });
  assert.equal(me.idle(), 1);
  me.ask();
  me.on.pointerdown({ target: me.page });
  me.on.pointermove({ pointerType: 'mouse', buttons: 0 });
  me.wait(400);
  assert.equal(me.idle(), 2);
});
