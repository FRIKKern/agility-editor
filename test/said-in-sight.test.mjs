// When the place for what the bar says is out of sight, its line is shown at the edge of what the author sees, and
// goes back when the place is in sight again. The boxes and the browser's top layer are made up here: that the line is
// drawn over the page, and that nothing moves, is measured in Chrome (scripts/dev-said-in-sight.test.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { showEditHint } from '../src/element/edit-hint.js';
import { sayKey } from '../src/element/key-note.js';
import { putSaid, saidPlace, sayIn, stopSaid } from '../src/chrome/said-place.js';

const box = (top, height, left = 0, width = 390) => ({ top, height, left, width, bottom: top + height,
  right: left + width });

/** A window of 390 × 844 px, with the place for messages `at` px down. */
function page(at, both = false) {
  const { window: win } = new JSDOM('<header></header><bp-agility><div data-slot=agility-bar></div>'
    + '<textarea style="font-size: 16px"></textarea></bp-agility><aside></aside>'
    + (both ? '<bp-agility><div data-slot=agility-bar></div></bp-agility>' : ''), { pretendToBeVisual: true });
  const doc = win.document, editor = doc.querySelector('bp-agility'), header = doc.querySelector('header');
  const eye = Object.assign(new win.EventTarget(), { offsetTop: 0, offsetLeft: 0, height: 844, width: 390, scale: 1 });
  const it = { at, clip: [0, 844], header: 0 }, layer = new Set();
  Object.defineProperty(win, 'visualViewport', { value: eye });
  win.ResizeObserver = class { observe() {} disconnect() {} };
  win.IntersectionObserver = class {
    constructor(run) { this.run = run; }
    observe(node) {
      this.on = true;
      setTimeout(() => {
        if (!this.on) return;
        const place = node.getBoundingClientRect(), top = Math.max(place.top, it.clip[0]);
        const high = Math.max(0, Math.min(place.bottom, it.clip[1]) - top);
        this.run([{ boundingClientRect: place, intersectionRect: high ? box(top, high) : box(0, 0, 0, 0) }]);
      });
    }
    disconnect() { this.on = false; }
  };
  Object.assign(win.HTMLElement.prototype, { showPopover() { layer.add(this); },
    hidePopover() { layer.delete(this); } });
  const line = saidPlaceOf(), hold = line.parentElement;
  function saidPlaceOf() {
    // The place looks at itself as soon as it is made.
    win.Element.prototype.getBoundingClientRect = function () {
      if (this.dataset?.slot === 'agility-said') return box(it.at, 40);
      if (this.dataset?.slot === 'agility-said-line') return box(it.at, 40);
      if (this === header) return box(0, it.header);
      if (this.localName === 'textarea') return box(it.caret ?? 2000, 30);
      return box(0, 0, 0, 0);
    };
    doc.elementsFromPoint = (_, y) => (y < it.header ? [header, doc.body] : [doc.body]);
    return saidPlace(editor);
  }
  const note = doc.createElement('p');
  putSaid(editor, [note], 'answer');
  const settled = () => pause(60);
  return { win, doc, editor, it, eye, line, hold, layer, note, header, settled,
    up: () => layer.has(line), top: () => parseFloat(line.style.inset),
    say: async (words) => { sayIn(note, words); await settled(); },
    async scroll(to) { it.at = to; win.dispatchEvent(new win.Event('scroll')); await settled(); } };
}

test('in sight, nothing is done; scrolled away the line is lifted, and it goes back with the place', async () => {
  const { say, scroll, up, top, line, hold, editor } = page(100), before = line.style.cssText;
  await say('Moved to row 3.');
  assert.deepEqual([up(), hold.style.height, line.style.cssText], [false, '', before]);
  await scroll(-600);
  assert.deepEqual([up(), top(), line.style.position, line.style.pointerEvents], [true, 8, 'fixed', 'none']);
  assert.equal(line.parentElement, hold, 'it is never moved in the document');
  await scroll(100);
  assert.deepEqual([up(), hold.style.height, line.hasAttribute('popover')], [false, '', false]);
  assert.equal(line.style.cssText, before, 'and nothing is left on it');
  stopSaid(editor);
});

test('said while it is out of sight, below or above, or in a part of an app that scrolls: seen at once', async () => {
  for (const [at, clip] of [[1500, [0, 844]], [-300, [0, 844]], [500, [0, 400]]]) {
    const { say, up, it, line, editor } = page(at);
    it.clip = clip;
    await say('Undid: moved.');
    assert.ok(up(), `${at}`);
    await say('');
    assert.equal(up(), false, 'it goes when nothing is said');
    await say('Redid: moved.');
    assert.ok(up());
    assert.equal(line.textContent, 'Redid: moved.');
    stopSaid(editor);
    assert.equal(up(), false, 'the editor is taken down');
  }
});

test('a keyboard that moves what is seen has the line at the top of what is left', async () => {
  const { say, up, top, eye, win, editor, settled } = page(20);
  await say('Not saved.');
  assert.equal(up(), false);
  Object.assign(eye, { offsetTop: 300, height: 500 });
  eye.dispatchEvent(new win.Event('scroll'));
  await settled();
  assert.deepEqual([up(), top()], [true, 308]);
  // Zoomed in by hand is another matter.
  eye.scale = 2;
  eye.dispatchEvent(new win.Event('resize'));
  await settled();
  assert.equal(up(), false);
  stopSaid(editor);
});

test('it stands under a bar of the app’s, and at the bottom where the top has the caret', async () => {
  const { say, up, top, it, header, doc, editor, scroll } = page(-300);
  header.style.position = 'sticky';
  header.style.top = '0';
  it.header = 64;
  await say('Moved to row 3.');
  assert.equal(top(), 72);
  it.caret = 90;
  doc.querySelector('textarea').focus();
  await scroll(-310);
  assert.equal(top(), 844 - 40 - 8);
  it.caret = 400;
  await scroll(-320);
  assert.equal(top(), 844 - 40 - 8, 'it stays there for as long as it can');
  // The bar of an app also hides a place that is inside the window.
  await scroll(10);
  assert.ok(up());
  await scroll(64);
  assert.equal(up(), false);
  // Padding in px is an extra, and in percent it says nothing.
  it.header = 0;
  doc.documentElement.style.scrollPaddingTop = '100px';
  await scroll(-300);
  assert.equal(top(), 108);
  doc.documentElement.style.scrollPaddingTop = '10%';
  await scroll(-310);
  assert.equal(top(), 8);
  stopSaid(editor);
});

test('beside the text with the caret it stays at the top, and at the bottom where it would reach over it', async () => {
  const { say, up, top, line, doc, editor } = page(-300), text = doc.querySelector('textarea');
  let wide = 160;
  line.getBoundingClientRect = () => box(0, 40, 12, wide);
  text.getBoundingClientRect = () => box(12, 30, 200, 180);
  text.focus();
  await say('Moved to row 3.');
  assert.deepEqual([up(), top()], [true, 8]);
  wide = 300;
  await say('This block can’t be seen.');
  assert.deepEqual([up(), top()], [true, 844 - 40 - 8]);
  stopSaid(editor);
});

test('nothing is lifted, moved or put back under a press, nor before its click', async () => {
  const { say, up, doc, win, editor, scroll } = page(-300);
  const press = (type) => doc.body.dispatchEvent(new win.Event(type, { bubbles: true }));
  press('pointerdown');
  await say('Moved to row 3.');
  assert.equal(up(), false);
  press('pointerup');
  await pause(100);
  assert.equal(up(), false);
  await pause(400);
  assert.equal(up(), true);
  press('pointerdown');
  await scroll(100);
  assert.equal(up(), true);
  press('pointercancel');
  await pause(500);
  assert.equal(up(), false);
  stopSaid(editor);
});

test('a hint stays in its place, and an open dialog has the window alone', async () => {
  const { say, up, doc, note, editor, win, settled } = page(-300);
  await say('Moved to row 3.');
  assert.ok(up());
  const dialog = doc.body.appendChild(doc.createElement('dialog'));
  dialog.setAttribute('open', '');
  dialog.getClientRects = () => [box(0, 10)];
  dialog.dispatchEvent(new win.Event('focusin', { bubbles: true }));
  await settled();
  assert.equal(up(), false);
  dialog.remove();
  note.parentElement.toggleAttribute('data-hint', true);
  await say('Page not checked yet.');
  assert.equal(up(), false);
  stopSaid(editor);
});

test('in a part of an app that scrolls it stays inside that part, and without room it is not lifted', async () => {
  const { say, up, top, it, doc, editor, scroll } = page(-300), pane = doc.createElement('div');
  editor.replaceWith(pane);
  pane.append(editor);
  pane.style.overflowY = 'auto';
  let high = 700;
  pane.getBoundingClientRect = () => box(64, high);
  Object.defineProperties(pane, { clientHeight: { get: () => high }, clientWidth: { value: 390 },
    scrollHeight: { value: 3000 } });
  it.clip = [64, 764];
  saidPlace(editor);
  await say('Moved to row 3.');
  assert.deepEqual([up(), top()], [true, 72], 'under the app’s own header, which neither is fixed nor sticks');
  it.caret = 80;
  doc.querySelector('textarea').focus();
  await scroll(-310);
  assert.equal(top(), 764 - 40 - 8, 'nor over what is under that part');
  high = 50;
  it.clip = [64, 114];
  await scroll(-320);
  assert.equal(up(), false);
  high = 700;
  it.clip = [64, 764];
  await scroll(-330);
  assert.equal(up(), true);
  stopSaid(editor);
});

/** Makes `node` 700 px high, 64 px down the window, with more in it. @param {any} it @param {any} node */
function scrolls(it, node) {
  node.style.overflowY = 'auto';
  node.getBoundingClientRect = () => box(64, 700);
  Object.defineProperties(node, { clientHeight: { value: 700 }, clientWidth: { value: 390 },
    scrollHeight: { value: 3000 } });
  it.clip = [64, 764];
}

test('an editor that scrolls by itself keeps the line inside itself', async () => {
  const { say, up, top, it, editor } = page(-300);
  scrolls(it, editor);
  await say('Undid: moved.');
  assert.deepEqual([up(), top()], [true, 72]);
  stopSaid(editor);
});

test('a part that scrolls inside a web component, round its slot, keeps the line inside too', async () => {
  const { say, up, top, it, doc, editor } = page(-300), host = doc.createElement('div');
  editor.replaceWith(host);
  const pane = host.attachShadow({ mode: 'open' }).appendChild(doc.createElement('div'));
  pane.append(doc.createElement('slot'));
  host.append(editor);
  scrolls(it, pane);
  saidPlace(editor);
  await say('Undid: moved.');
  assert.deepEqual([up(), top()], [true, 72]);
  stopSaid(editor);
});

test('how to write stays in its place', async () => {
  const { doc, editor, up, settled } = page(-300), canvas = editor.appendChild(doc.createElement('div'));
  sayKey(canvas, 'Moved to row 3.');
  await settled();
  assert.equal(up(), true);
  showEditHint(canvas, doc.querySelector('textarea'), true);
  await settled();
  assert.match(editor.querySelector('[data-slot=agility-key-note]').textContent, /save/i);
  assert.equal(up(), false);
  sayKey(canvas, 'Undid: moved.');
  await settled();
  assert.equal(up(), true, 'what is said next is seen');
  stopSaid(editor);
});

test('of two editors the one that speaks last has the line lifted', async () => {
  const { say, up, doc, layer, editor, scroll, settled } = page(-300, true);
  const other = doc.querySelectorAll('bp-agility')[1];
  const note = doc.createElement('p'), line = saidPlace(other);
  putSaid(other, [note], 'answer');
  await say('One.');
  sayIn(note, 'Two.');
  await settled();
  await scroll(-310);
  assert.deepEqual([up(), layer.has(line)], [false, true]);
  await say('Three.');
  await scroll(-320);
  assert.deepEqual([up(), layer.has(line)], [true, false]);
  await say('');
  await scroll(-330);
  assert.equal(layer.has(line), true, 'and the other comes forward again');
  for (const each of [editor, other]) stopSaid(each);
});

test('from right to left it stands at the right end of its place', async () => {
  const { say, line, editor } = page(-300);
  line.style.direction = 'rtl';
  const { getBoundingClientRect: usual } = line;
  line.getBoundingClientRect = function () { return line.style.position ? box(0, 40, 0, 100) : usual.call(line); };
  await say('Moved to row 3.');
  assert.match(line.style.inset, / 282px$/, 'its room is 390 px, and 8 of them are air');
  stopSaid(editor);
});
