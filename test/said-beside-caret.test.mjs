// A message of several lines, shown at the edge of what the author sees, keeps off the line they write in and off a
// button with the focus, when the top and the bottom would both cover it: it is only as high as there is room beside
// that, and scrolls inside itself. The boxes and the browser's top layer are made up here, in a part of 320 × 200 px.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { putSaid, saidPlace, sayIn, stopSaid } from '../src/chrome/said-place.js';

const box = (top, height, left = 0, width = 320) => ({ top, height, left, width, bottom: top + height,
  right: left + width });
const SAID = 'Not written: “Please remember to bring the signed permission slips before tomorrow morning’s meeting”.';

/** The bar is scrolled away. A line of the message is 20 px high, with `letters` letters in 168 px. What has the focus
 * is `on`, `at` px down and `high` px high; the caret is in its first line. */
function page(t, { on = 'textarea', at = 90, high = 20, seen = 200, letters = 25 } = {}) {
  const { window: win } = new JSDOM('<bp-agility><div data-slot=agility-bar></div><textarea></textarea>'
    + '<button>Bold</button></bp-agility>', { pretendToBeVisual: true });
  const doc = win.document, editor = doc.querySelector('bp-agility'), field = doc.querySelector(on);
  const eye = Object.assign(new win.EventTarget(), { offsetTop: 0, offsetLeft: 0, height: seen, width: 320,
    scale: 1 });
  const it = { at, high, limits: [] }, layer = new Set(), real = win.getComputedStyle.bind(win);
  const note = doc.createElement('p');
  field.style.cssText = 'font-size: 16px; line-height: 20px';
  Object.defineProperty(win, 'visualViewport', { value: eye });
  win.ResizeObserver = class { observe() {} disconnect() {} };
  win.IntersectionObserver = class {
    constructor(run) { this.run = run; }
    observe(node) {
      this.on = true;
      setTimeout(() => {
        const boundingClientRect = node.getBoundingClientRect();
        if (this.on) this.run([{ boundingClientRect, intersectionRect: box(0, 0, 0, 0) }]);
      });
    }
    disconnect() { this.on = false; }
  };
  win.getComputedStyle = (node) => node.dataset?.slot === 'agility-said' ? { minHeight: '20px', height: '20px' }
    : real(node);
  const all = () => 20 * Math.ceil((note.dataset.said ?? note.textContent).length / letters);
  Object.assign(win.HTMLElement.prototype, { showPopover() { layer.add(this); },
    hidePopover() { layer.delete(this); } });
  Object.defineProperties(win.HTMLElement.prototype, { offsetHeight: { get: all }, scrollHeight: { get() {
    if (this === line) it.limits.push(this.style.maxHeight);
    return all();
  } } });
  win.Element.prototype.getBoundingClientRect = function () {
    if (this === field) return box(it.at, it.high, 30, 260);
    if (this.dataset?.slot === 'agility-said') return box(-300, 20, 12, 168);
    if (this.dataset?.slot !== 'agility-said-line') return box(0, 0, 0, 0);
    return box(-300, Math.min(all(), parseFloat(this.style.maxHeight) || all()), 12, 168);
  };
  doc.elementsFromPoint = () => [doc.body];
  const line = saidPlace(editor);
  line.style.fontSize = '14px';
  note.toggleAttribute('data-words', true);
  putSaid(editor, [note], 'answer', { fits: true });
  t.after(() => stopSaid(editor));
  field.focus();
  const settled = () => pause(60);
  return { it, line, eye, field, win, settled, note,
    /** From where to where the message goes, or null in its place. */
    where() {
      const top = parseFloat(line.style.inset);
      return layer.has(line) ? [top, top + line.getBoundingClientRect().height] : null;
    },
    say: async (words = SAID) => {
      sayIn(note, `${words} The text was no longer open.`, { short: words });
      await settled();
    },
    move: async (to) => { it.at = to; doc.dispatchEvent(new win.Event('input')); await settled(); } };
}

for (const on of ['textarea', 'button']) {
  test(`a tall message keeps off a ${on} that both edges would cover, and scrolls inside itself`, async (t) => {
    const { say, where, line, move } = page(t, { on }), air = on === 'button' ? 4 : 0;
    await say();
    assert.deepEqual(where(), [8, 78 + air], 'five lines are 100 px, and there is room for fewer');
    assert.deepEqual([line.style.overflow, line.style.pointerEvents], ['auto', 'auto']);
    // The larger room, on either side.
    await move(110);
    assert.deepEqual(where(), [8, 98 + air]);
    await move(80);
    assert.deepEqual(where(), [112 - air, 192]);
    // All of it again, once there is room.
    await move(150);
    assert.deepEqual([where(), line.style.overflow], [[8, 108], 'visible']);
  });
}

test('how far the author has scrolled it stays, for as long as the room is the same', async (t) => {
  const { it, say, line, win, settled } = page(t);
  await say();
  it.limits.length = 0;
  line.dispatchEvent(new win.Event('scroll'));
  await settled();
  assert.deepEqual([...new Set(it.limits)], ['70px'], 'made higher in between, it would be back at its first line');
});

test('where neither side has room for a line, one line is shown at the same edge as before', async (t) => {
  // 140 px are seen, and a button of 70 px in the middle leaves 19 px on each side of it, with air.
  const { say, where } = page(t, { on: 'button', at: 35, high: 70, seen: 140 });
  await say('Not written: “meeting”.');
  assert.deepEqual(where(), [8, 28]);
  await say();
  assert.deepEqual(where(), [8, 28]);
});

test('zoomed in it keeps off the caret in the same way, and stays in its place without room for a line', async (t) => {
  const { say, where, eye, move, win } = page(t);
  eye.scale = 1.5;
  eye.dispatchEvent(new win.Event('resize'));
  await pause(420);
  await say();
  assert.deepEqual(where(), [8, 78]);
  Object.assign(eye, { height: 90 });
  await move(35);
  assert.equal(where(), null);
});
