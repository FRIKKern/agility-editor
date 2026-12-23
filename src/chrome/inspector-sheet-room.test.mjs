// Under 1660 px the pinned sheet is capped at 38dvh. Where the page leaves more room under the canvas, the sheet sits
// in the page and takes that room down to the window's bottom edge, so its last field isn't cut off under Apply.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { createChromeBar } from './bar.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const frame = () => new Promise((done) => setTimeout(done, 5));

/** The standalone page under 1660 px, `bar` in the editor's bar, with the inspector mounted as a pinned sheet. */
function mount(bar = '') {
  const { window } = new JSDOM(`<main><bp-agility>${bar}<div data-slot="agility-canvas"></div></bp-agility>`
    + '<aside class="inspector"></aside></main>');
  const { document: doc } = window;
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  window.requestAnimationFrame = (/** @type {() => void} */ run) => setTimeout(run);
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')), {
    section: createM1Page(), selected: ['a1'], fields: [], readOnly: false, deleteBlock() {},
  });
  const at = { canvasBottom: 288, pinned: true };
  editor.getBoundingClientRect = () => ({ top: 0, bottom: at.canvasBottom });
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  const sheet = { position: 'sticky', bottom: '0px', maxHeight: '321px', marginTop: '0px' };
  const style = window.getComputedStyle.bind(window);
  const flow = { position: 'static', bottom: 'auto', maxHeight: 'none' };
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ node, /** @type {string} */ pseudo) =>
    node === aside ? (at.pinned ? sheet : flow) : pseudo ? { height: '0px' } : style(node));
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  let onSaved;
  try {
    onSaved = mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector: aside, getDraft: () => undefined }));
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  return { window, doc, aside, at, editor, onSaved };
}

test('the sheet takes the room under the canvas, never less than its cap, and never grows on a scroll', async (t) => {
  const { window, aside, at } = mount();
  t.after(() => window.close());
  await frame();
  assert.equal(aside.style.maxHeight, '556px', 'in the page under the canvas: down to the window bottom');
  at.canvasBottom = 700;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '', 'less room than the cap: pinned at the cap, over the canvas');
  at.canvasBottom = 100;
  window.dispatchEvent(new window.Event('resize'));
  await frame();
  assert.equal(aside.style.maxHeight, '744px');
  at.canvasBottom = 40;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '744px', 'scrolling never grows it: nothing in it moves under the pointer');
  at.canvasBottom = 300;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '544px', 'scrolling back up gives the room back');
  at.pinned = false;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '', 'not a sheet: no cap of its own');
});

test('a scroll near the end leaves page and grown sheet as they are', async (t) => {
  const { window, aside, at, editor } = mount();
  t.after(() => window.close());
  at.canvasBottom = 47;
  window.dispatchEvent(new window.Event('resize'));
  await frame();
  assert.equal(aside.style.maxHeight, '797px');
  // Laid out at its cap, the page is shorter, and the browser scrolls it up.
  const measured = () => { if (!aside.style.maxHeight) at.canvasBottom = 481; };
  editor.getBoundingClientRect = () => { measured(); return { top: 0, bottom: at.canvasBottom }; };
  const style = window.getComputedStyle;
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ node) => {
    const all = style(node);
    return node !== aside ? all : { ...all, get bottom() { measured(); return '0px'; },
      get marginTop() { measured(); return '0px'; } };
  });
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.deepEqual([aside.style.maxHeight, at.canvasBottom], ['797px', 47]);
});

test('a lift above the sheet measures the sheet as the scroll leaves it, not as it grew', async (t) => {
  const { window, doc, aside, at } = mount('<div data-slot="agility-bar"><span tabindex="0">Undo</span></div>');
  t.after(() => window.close());
  /** @type {unknown[]} */ const scrolls = [];
  window.scrollBy = /** @type {any} */ ((/** @type {unknown} */ to) => scrolls.push(to));
  aside.getBoundingClientRect = () => {
    const height = parseFloat(aside.style.maxHeight) || 321;
    return /** @type {DOMRect} */ ({ top: 844 - height, bottom: 844, height, left: 0, right: 390 });
  };
  await frame();
  assert.equal(aside.style.maxHeight, '556px', 'at the end of the page the sheet grew to the room');
  // Shift+Tab to Undo scrolled the page up in the same frame: the canvas now ends lower, and Undo's ring is 16 px
  // above the capped sheet's top (523).
  const undo = /** @type {HTMLElement} */ (doc.querySelector('[tabindex]'));
  undo.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 470, bottom: 506, left: 0, right: 80 });
  at.canvasBottom = 700;
  undo.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '', 'back at its cap');
  assert.deepEqual(scrolls, [], 'clear of the sheet that stays: the page is not lifted against the grown one');
});

test('returning from resize keeps both history rings between the window edge and the inspector', async (t) => {
  const { window, doc, aside, at } = mount();
  t.after(() => window.close());
  const { bar, undoSlot, toolbar, sync } = createChromeBar(doc, {
    frame: 'wide', onFrame() {}, onUndo() {}, onRedo() {},
  });
  doc.querySelector('bp-agility').prepend(bar);
  sync({ frame: 'wide', canUndo: true, canRedo: true, undoTitle: 'Resize', readOnly: false });
  const redo = /** @type {HTMLElement} */ (toolbar.querySelector('[aria-label=Redo] [data-slot=button]'));
  undoSlot.tabIndex = redo.tabIndex = 0;
  at.canvasBottom = 900;
  aside.getBoundingClientRect = () => new window.DOMRect(0, 523, window.innerWidth, 321);
  let y = 0;
  window.scrollBy = ({ top }) => { y += top; };
  const rect = () => new window.DOMRect(100, -y, 80, 36);
  undoSlot.getBoundingClientRect = redo.getBoundingClientRect = rect;
  for (const width of [1280, 390, 1800]) {
    window.innerWidth = width;
    at.pinned = width < 1660;
    // Chrome can leave Undo's centre visible with its first six pixels above the window.
    y = 6;
    undoSlot.focus();
    await frame();
    assert.ok(rect().top >= 8, 'Undo ring clipped at ' + width);
    const end = at.pinned ? 523 : window.innerHeight;
    y = 36 + 2 - end;
    redo.focus();
    await frame();
    assert.ok(rect().bottom <= end - 8, 'Redo ring clipped at ' + width);
  }
  y = 6;
  undoSlot.focus();
  undoSlot.blur();
  await frame();
  assert.equal(y, 6, 'a stale focus callback must leave the page alone');
  window.dispatchEvent(new window.Event('pointerdown'));
  undoSlot.focus();
  await frame();
  assert.equal(y, 6, 'do not move a pressed button');
});

test('saving a new paragraph rechecks fractional overflow and leaves the focus ring in view', () => {
  const { editor, window, at, onSaved } = mount();
  at.pinned = false;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const block = canvas.appendChild(window.document.createElement('div'));
  Object.assign(block.dataset, { slot: 'agility-block', blockId: 'p1' });
  block.tabIndex = 0;
  let bottom = window.innerHeight - 32;
  block.getBoundingClientRect = () => ({ top: bottom - 76, bottom });
  /** @type {string[]} */ const margins = [];
  block.scrollIntoView = () => margins.push(block.style.scrollMarginBlock);
  editor.selected = ['p1'];
  block.focus();
  assert.equal(margins.length, 0);
  bottom = window.innerHeight + 0.25;
  onSaved();
  assert.equal(margins.length, 1);
  assert.ok(parseFloat(margins[0]) >= 4);
  assert.equal(block.style.scrollMarginBlock, '');
  block.blur();
  onSaved();
  assert.equal(margins.length, 1, 'a later save leaves focus elsewhere alone');
});

test('the last delete makes room for the whole form and its refusal without covering the selected block', async t => {
  const { window, editor, doc, aside, at } = mount();
  t.after(() => window.close());
  await frame();
  at.canvasBottom = 510;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const block = canvas.appendChild(doc.createElement('div'));
  block.dataset.slot = 'agility-block';
  block.setAttribute('aria-selected', 'true');
  block.getBoundingClientRect = () => new window.DOMRect(0, at.canvasBottom - 130, 320, 112);
  const panel = aside.querySelector('[data-slot=agility-block-inspector]');
  panel.getBoundingClientRect = () => new window.DOMRect(0, 510, 360, 470);
  aside.getBoundingClientRect = () => new window.DOMRect(0, at.canvasBottom, 390, 844 - at.canvasBottom);
  aside.scrollTop = 88;
  window.scrollBy = ({ top }) => { at.canvasBottom -= top; };
  editor.section.blocks = editor.section.blocks.filter(block => block.id === 'a1');
  editor.dispatchEvent(new window.CustomEvent('bp-agility:select', { bubbles: true }));
  await frame();
  assert.ok(aside.querySelector('[id^=agility-delete-note-]:not([hidden])'));
  assert.ok(parseFloat(aside.style.maxHeight) >= 470, 'all fields above the pinned actions');
  assert.ok(at.canvasBottom <= 374 && block.getBoundingClientRect().top >= 0);
  assert.equal(aside.scrollTop, 0);
  aside.scrollTop = 85;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.scrollTop, 85, 'manual scrolling after the selection leaves the form alone');
});

test('a short article fits above the phone sheet right through its bottom padding', t => {
  const { window, editor, aside, doc } = mount();
  t.after(() => window.close());
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const block = canvas.appendChild(doc.createElement('div'));
  Object.assign(block.dataset, { slot: 'agility-block', blockId: 'a1' });
  const end = window.innerHeight - 321;
  let y = 0;
  aside.getBoundingClientRect = () => new window.DOMRect(0, end, 390, 321);
  canvas.getBoundingClientRect = () => new window.DOMRect(0, 463 - y, 390, 390);
  block.getBoundingClientRect = () => new window.DOMRect(0, 792 - y, 390, 52);
  block.scrollIntoView = () => { y = 844 - end; };
  window.scrollBy = ({ top }) => { y += top; };
  editor.dispatchEvent(new window.CustomEvent('bp-agility:select', { bubbles: true }));
  const box = canvas.getBoundingClientRect();
  assert.ok(box.bottom <= end && box.top >= 0, 'visible canvas ' + (end - box.top) + ' of ' + box.height);
});

test('a sheet that grew shows all of it where the focused field has room, and leaves it alone otherwise', async (t) => {
  const { window, aside, at } = mount();
  t.after(() => window.close());
  await frame();
  const field = aside.appendChild(window.document.createElement('div'));
  field.tabIndex = 0;
  field.focus();
  let y = 100;
  aside.getBoundingClientRect = () => new window.DOMRect(0, 844 - 600, 390, 600);
  field.getBoundingClientRect = () => new window.DOMRect(0, y, 300, 30);
  const grow = async (/** @type {number} */ bottom) => {
    aside.scrollTop = 90;
    at.canvasBottom = bottom;
    window.dispatchEvent(new window.Event('resize'));
    await frame();
    return aside.scrollTop;
  };
  y = 780;
  assert.equal(await grow(260), 90, 'the field would end under the window');
  y = 400;
  assert.equal(await grow(260), 90, 'it did not grow: the author scrolled it there');
  assert.equal(await grow(200), 0, 'it grew, and the field has room below all of it');
});
