import { deepEqual, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { pressWhenStill } from '../test-support/chrome-env.mjs';

// A fake page and tab: the target's top is `top(frame)`, each animation frame moves the clock on, a point hits the
// target only inside its current box, and a press sends pointerdown to whatever is under it then.
function page(top, { cover = false } = {}) {
  let frame = 0;
  const other = { outerHTML: '<div class="picker">x</div>' };
  const target = {
    outerHTML: '<button aria-label="Apply">Apply</button>',
    getBoundingClientRect: () => ({ x: 10, y: top(frame), width: 60, height: 30 }),
    contains: (node) => node === target,
  };
  const document = {
    querySelector: () => target,
    elementFromPoint: (x, y) => {
      const r = target.getBoundingClientRect();
      return !cover && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height ? target : other;
    },
  };
  const window = {}, listeners = [], presses = [];
  const globals = {
    document, window,
    requestAnimationFrame: (run) => setImmediate(() => { frame += 1; run(); }),
    setTimeout: (run, ms) => setTimeout(run, ms).unref(),
    addEventListener: (type, run) => listeners.push(run),
  };
  const evaluate = async (expression) => new Function(...Object.keys(globals), `return ${expression}`)(
    ...Object.values(globals));
  const send = async (method, { type, x, y }) => {
    equal(method, 'Input.dispatchMouseEvent');
    presses.push([type, x, y]);
    if (type !== 'mousePressed') return;
    for (const run of listeners.splice(0)) run({ target: document.elementFromPoint(x, y) });
  };
  return { tab: { evaluate, send }, presses };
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
