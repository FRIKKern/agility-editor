import { deepEqual, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { pressInView, pressWhenStill } from '../test-support/chrome-env.mjs';

// A fake page and tab: the target's top is `top(frame)`, each animation frame moves the clock on, a point hits the
// target only inside its current box, and the mouse sends its event to whatever is under it then. The first `undrawn`
// events go to a frame of its own instead, which the page hears nothing of. `over` takes the moves on the page.
function page(top, { cover = false, undrawn = 0, over = undefined } = {}) {
  let frame = 0;
  const other = { outerHTML: '<div class="picker">x</div>' };
  const target = {
    outerHTML: '<button aria-label="Apply">Apply</button>',
    getBoundingClientRect: () => ({ x: 10, y: top(frame), width: 60, height: 30 }),
    contains: (node) => node === target,
    scrollIntoView: ({ block }) => { scrolls.push(block); },
  };
  const document = {
    querySelector: () => target,
    elementFromPoint: (x, y) => {
      const r = target.getBoundingClientRect();
      return !cover && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height ? target : other;
    },
  };
  const window = {}, presses = [], scrolls = [];
  let listeners = [];
  const globals = {
    document, window,
    requestAnimationFrame: (run) => setImmediate(() => { frame += 1; run(); }),
    setTimeout: (run, ms) => setTimeout(run, ms).unref(),
    addEventListener: (type, run) => listeners.push({ type, run }),
  };
  const evaluate = async (expression) => new Function(...Object.keys(globals), `return ${expression}`)(
    ...Object.values(globals));
  const send = async (method, { type, x, y }) => {
    equal(method, 'Input.dispatchMouseEvent');
    presses.push([type, x, y]);
    const event = { mouseMoved: 'pointermove', mousePressed: 'pointerdown' }[type];
    if (!event || undrawn-- > 0) return;
    const heard = listeners.filter((each) => each.type === event), at = document.elementFromPoint(x, y);
    listeners = listeners.filter((each) => each.type !== event);
    for (const { run } of heard) run({ target: event === 'pointermove' && over ? over : at });
  };
  return { tab: { evaluate, send }, presses, scrolls };
}

test('pressWhenStill waits out a target that moves for a few frames and presses where it came to rest', async () => {
  // Measured at once, the centre is y 881; Apply comes to rest 70 px lower, as in #568.
  const { tab, presses } = page((frame) => 866 + Math.min(frame, 5) * 14);
  await pressWhenStill(tab, '[aria-label=Apply]');
  deepEqual(presses, [['mouseMoved', 40, 951], ['mousePressed', 40, 951], ['mouseReleased', 40, 951]]);
});

test('pressWhenStill names the control when it never holds still', async () => {
  const { tab, presses } = page((frame) => frame * 10);
  await rejects(pressWhenStill(tab, '[aria-label=Apply]', { name: 'Apply', timeoutMs: 100 }),
    /^Error: Apply did not hold still to be pressed in 100 ms: it was still moving, from 10,\d+,60,30 to 10,\d+,/);
  deepEqual(presses, []);
});

test('pressWhenStill names what covers a still control, and never presses it', async () => {
  const { tab, presses } = page(() => 100, { cover: true });
  await rejects(pressWhenStill(tab, '[aria-label=Apply]', { name: 'Apply', timeoutMs: 50 }),
    /Apply did not hold still to be pressed in 50 ms: it is under <div class="picker">$/);
  deepEqual(presses, []);
});

test('pressWhenStill fails when the press lands somewhere else', async () => {
  let pressed = false;
  const { tab } = page(() => (pressed ? 300 : 100));
  const send = tab.send;
  tab.send = async (method, params) => {
    pressed ||= params.type === 'mousePressed';
    return send(method, params);
  };
  await rejects(pressWhenStill(tab, '[aria-label=Apply]', { name: 'Apply' }),
    /^Error: Apply: the press landed on <div class="picker">$/);
});

test('pressWhenStill presses once, when the scroll is drawn and the mouse reaches the control', async () => {
  const { tab, presses, scrolls } = page(() => 100, { undrawn: 3 });
  await pressInView(tab, '[aria-label=Apply]', 'nearest');
  deepEqual(scrolls, ['nearest'], 'scrolled once');
  deepEqual(presses.map(([type]) => type), [...Array(4).fill('mouseMoved'), 'mousePressed', 'mouseReleased']);
  deepEqual(presses.at(-1), ['mouseReleased', 40, 115], 'in the middle');
});

test('pressWhenStill never presses a control the mouse does not reach, and says who has the mouse', async () => {
  const lost = page(() => 100, { undrawn: Infinity });
  await rejects(pressWhenStill(lost.tab, '[aria-label=Apply]', { name: 'Apply', timeoutMs: 50 }),
    /^Error: Apply did not hold still to be pressed in 50 ms: it has not got the pointer: what the browser drew there/);
  const taken = page(() => 100, { over: { outerHTML: '<div class="veil">x</div>' } });
  await rejects(pressWhenStill(taken.tab, '[aria-label=Apply]', { name: 'Apply', timeoutMs: 50 }),
    /Apply did not hold still to be pressed in 50 ms: it has not got the pointer: <div class="veil"> has$/);
  for (const { presses } of [lost, taken]) equal(presses.some(([type]) => type !== 'mouseMoved'), false);
});

test('pressWhenStill presses a control that does nothing only once, and leaves it to the test to notice', async () => {
  const { tab, presses } = page(() => 100);
  await pressWhenStill(tab, '[aria-label=Apply]');
  equal(presses.filter(([type]) => type === 'mousePressed').length, 1);
});
