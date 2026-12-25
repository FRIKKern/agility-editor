// The window gets another width, as when a phone is turned, while the author writes a number under Layout
// (docs/TEXT-OWNER.md, rule 3): the page keeps its layout, and the number its field, until the author leaves it.
// Numbers that are left standing hold nothing. The widths are made up here: jsdom lays nothing out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { document, Event, HTMLElement, mountPanel } from '../test-support/publish-panel.mjs';

const win = /** @type {any} */ (document.defaultView);
/** @type {Set<any>} */ const sized = new Set();
win.ResizeObserver = class {
  nodes = new Set();
  constructor(/** @type {any} */ run) { this.run = run; sized.add(this); }
  observe(/** @type {Element} */ node) { this.nodes.add(node); }
  unobserve(/** @type {Element} */ node) { this.nodes.delete(node); }
  disconnect() { this.nodes.clear(); sized.delete(this); }
};
let width = 390;
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return width; } });
const { KeyboardEvent } = win;

/** An app 390 px wide, in Compact, with Layout open on the paragraph. @param {any} t */
async function open(t) {
  width = 390;
  const { app } = await mountPanel(t), { editor } = app, root = editor.parentElement;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const turn = async (/** @type {number} */ to) => {
    width = to;
    for (const each of [...sized]) if (each.nodes.has(editor)) each.run([{ target: editor, contentRect: { width } }]);
    await pause(5);
  };
  await turn(390);
  const span = () => root.querySelector('[data-slot=agility-place-inspector] [name=colSpan]');
  const button = (/** @type {string} */ label) =>
    root.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`);
  const click = async (/** @type {string} */ label) => { button(label).click(); await pause(5); };
  editor.focusBlock('p1');
  await pause(5);
  await click('Layout');
  const outside = document.body.appendChild(document.createElement('button'));
  t.after(() => outside.remove());
  assert.equal(editor.frame, 'compact');
  return { app, editor, canvas, span, turn, click, button, outside, root,
    async number(/** @type {string} */ value) {
      span().focus();
      span().value = value;
      span().dispatchEvent(new Event('input', { bubbles: true }));
      await pause(5);
    },
    leave: async () => { outside.focus(); await pause(10); } };
}

test('a number half written keeps the layout, and leaving the field lets it go', async (t) => {
  const { editor, number, turn, span, leave } = await open(t);
  await number('5');
  await turn(1280);
  assert.deepEqual([editor.frame, span().value], ['compact', '5']);
  assert.equal(document.activeElement, span());
  // Nothing on the canvas changes as the field is left.
  await leave();
  assert.equal(editor.frame, 'wide');
});

test('a number that can’t be used and is left behind holds nothing', async (t) => {
  const { editor, number, turn, leave } = await open(t);
  await number('0');
  await turn(1280);
  assert.equal(editor.frame, 'compact');
  await leave();
  assert.equal(editor.frame, 'wide');
  // Left before the window changed.
  await turn(390);
  await number('0');
  await leave();
  await turn(1280);
  assert.equal(editor.frame, 'wide');
});

test('Apply layout is not moved under its press, and the number goes in the layout it was written for', async (t) => {
  const { editor, number, turn, button } = await open(t);
  const compact = () => {
    const [, from, , to] = editor.section.layout.frames.compact.places.p1.area;
    return to - from;
  };
  await number('5');
  await turn(1280);
  const apply = button('Apply layout');
  apply.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  document.activeElement.blur(); // as in Safari, where a button takes no focus
  await pause(10);
  assert.equal(editor.frame, 'compact', 'not under the press');
  apply.dispatchEvent(new Event('pointerup', { bubbles: true }));
  apply.click();
  await pause(10);
  assert.deepEqual([editor.frame, compact()], ['wide', 5]);
});

test('Enter and Escape keep the author in the field, so the layout comes when they leave it', async (t) => {
  for (const key of ['Enter', 'Escape']) {
    const { app, editor, number, turn, span, leave } = await open(t), was = span().value;
    await number('5');
    await turn(1280);
    span().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await pause(20);
    // The number is in the page, or given up. What may change under the author is only the layout.
    assert.deepEqual([span().value, document.activeElement === span(), editor.frame],
      [key === 'Enter' ? '5' : was, true, 'compact'], key);
    await leave();
    assert.equal(editor.frame, 'wide', key);
    app.destroy();
  }
});

test('Layout that is closed lets the layout go', async (t) => {
  const { editor, number, turn, click } = await open(t);
  await number('5');
  await turn(1280);
  assert.equal(editor.frame, 'compact');
  await click('Layout');
  await pause(10);
  assert.equal(editor.frame, 'wide');
});

test('a width that is picked never waits', async (t) => {
  const { app, editor, number } = await open(t);
  await number('5');
  app.setViewport('wide');
  assert.equal(editor.frame, 'wide');
});

test('an open text and a number wait for each other', async (t) => {
  const { editor, canvas, number, turn, leave } = await open(t);
  await number('5');
  await turn(1280);
  const text = canvas.appendChild(document.createElement('textarea'));
  text.dataset.slot = 'agility-text';
  await leave();
  assert.equal(editor.frame, 'compact', 'the text is open still');
  await number('6');
  text.remove();
  await pause(10);
  assert.equal(editor.frame, 'compact', 'the number is being written still');
  await leave();
  assert.equal(editor.frame, 'wide');
});
