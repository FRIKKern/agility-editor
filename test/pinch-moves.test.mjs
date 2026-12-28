// A phone may send pointercancel first. Here the pointers keep coming, even after the pinch.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draw } from '../test-support/drawn-page.mjs';
import { quiet, view, WAYS } from '../test-support/held-saves.mjs';

for (const [name, mount] of Object.entries(WAYS)) {
  async function page(t) {
    const app = await mount(t), { editor } = app;
    editor.frame = 'compact';
    await quiet();
    const section = editor.section;
    section.layout.frames.compact.places.h1.area = [1, 1, 3, 5];
    editor.section = section;
    editor.focusBlock('h1');
    await quiet();
    const canvas = editor.querySelector('[data-slot=agility-canvas]');
    const block = canvas.querySelector('[data-block-id=h1]');
    const read = view.getComputedStyle;
    t.after(() => { view.getComputedStyle = read; });
    draw(view, canvas);
    const before = structuredClone(app.stored()), ops = [];
    editor.addEventListener('bp-agility:ops', (ev) => ops.push(ev.detail));
    const pointer = (kind, time, x, id = 1, target = canvas, pointerType = 'touch') => {
      const ev = new view.MouseEvent('pointer' + kind, { bubbles: true, cancelable: true,
        clientX: x, clientY: 80, buttons: kind === 'up' ? 0 : 1 });
      Object.assign(ev, { pointerId: id, pointerType, isPrimary: id === 1 });
      Object.defineProperty(ev, 'timeStamp', { value: time });
      target.dispatchEvent(ev);
    };
    const touch = (kind, time, count) => {
      const ev = new view.TouchEvent('touch' + kind, { bubbles: true, cancelable: true,
        touches: Array.from({ length: count }, (_, identifier) => ({ identifier })) });
      Object.defineProperty(ev, 'timeStamp', { value: time });
      block.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    const down = (handle = false, type = 'touch') => {
      pointer('down', 1000, 90, 1, handle ? block.querySelector('[data-resize=e]') : block, type);
      assert.ok(canvas.hasPointerCapture(1));
    };
    const unchanged = async () => {
      await quiet();
      const saves = app.waiting();
      await app.settle();
      assert.deepEqual(ops, []);
      assert.equal(saves, 0, 'no save was sent');
      assert.deepEqual(editor.section, section);
      assert.deepEqual(app.stored(), before);
      assert.equal(canvas.querySelector('[data-slot=agility-ghost]'), null);
      const notes = editor.querySelectorAll('[role=status], [role=alert]');
      assert.doesNotMatch([...notes].map((note) => note.textContent).join(' '), /\b(moved|resized)\b/i);
    };
    return { app, canvas, block, ops, pointer, touch, down, unchanged };
  }

  for (const time of [1050, 1130]) test(`${name}: second finger after ${time - 1000} ms`, async (t) => {
    const { canvas, block, pointer, touch, down, unchanged } = await page(t);
    down();
    pointer('down', time, 40, 2, time === 1050 ? view.document.body : block);
    const captured = canvas.hasPointerCapture(1);
    pointer('move', 1150, 150);
    const refused = touch('move', 1150, 2);
    const first = time === 1050 ? 2 : 1, last = 3 - first;
    pointer('up', 1160, 150, first);
    pointer('move', 1170, 180, last);
    const held = touch('move', 1170, 1);
    pointer('up', 1180, 180, last);
    await unchanged();
    assert.deepEqual([captured, refused, held], [false, false, false]);
  });

  for (const handle of [false, true]) test(`${name}: a pinch cancels a ${handle ? 'resize' : 'carry'}`, async (t) => {
    const { canvas, block, pointer, touch, down, unchanged } = await page(t);
    down(handle);
    const time = handle ? 1010 : 1150;
    pointer('move', time, 150);
    if (handle) assert.ok(block.style.width);
    else {
      pointer('move', time + 1, 160);
      assert.ok(canvas.parentElement.querySelector('[data-held]'));
    }
    assert.ok(canvas.querySelector('[data-slot=agility-ghost]'));
    assert.equal(touch('move', time + 2, 1), true);
    pointer('down', time + 10, 40, 2, block);
    assert.equal(canvas.hasPointerCapture(1), false);
    pointer('down', time + 20, 10, 3, block);
    assert.equal(touch('move', time + 30, 3), false);
    for (const id of [3, 2, 1]) pointer('up', time + 40, 150, id);
    await unchanged();
  });

  for (const kind of ['start', 'move']) test(`${name}: two touches at touch${kind} suffice`, async (t) => {
    const { pointer, touch, down, unchanged } = await page(t);
    down();
    assert.equal(touch(kind, 1150, 2), false);
    pointer('move', 1200, 150);
    pointer('up', 1250, 150);
    await unchanged();
  });

  for (const type of ['touch', 'pen', 'mouse']) test(`${name}: one ${type} still moves a block`, async (t) => {
    const { app, canvas, ops, pointer, down } = await page(t);
    down(false, type);
    if (type !== 'touch') {
      pointer('down', 1005, 40, 2, view.document.body);
      pointer('up', 1006, 40, 2, view.document.body);
    }
    const time = type === 'touch' ? 1150 : 1010;
    pointer('move', time, 150, 1, canvas, type);
    pointer('up', time + 20, 150, 1, canvas, type);
    await app.settle();
    assert.equal(ops.length, 1);
    assert.deepEqual(app.stored().layout.frames.compact.places.h1.area, [1, 3, 3, 7]);
  });
}
