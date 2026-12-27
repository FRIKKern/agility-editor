// What the author has scrolled to in the panel's form stays where it is as the form takes more room. And while a drag
// has the form down, nothing measures it: as it comes up again it has its height at once, so no button moves after it.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { keepLow } from './inspector-low.js';
import { fitSheetToRoom } from './inspector-sheet-room.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const CAP = 321, WINDOW = 844;

/** The form under the page. jsdom lays nothing out, so this says how high it is, and pulls the scroll back when what is
 * in it gets too short, as a browser does. @param {import('node:test').TestContext} t @param {number} content */
function mount(t, content) {
  const { window } = new JSDOM('<main><bp-agility></bp-agility><aside data-line data-open><div class="panel">'
    + '<ui-input><input data-slot="input"></ui-input>'
    + '<div data-slot="agility-line-actions"></div></div></aside></main>');
  t.after(() => window.close());
  const { document: doc } = window, aside = /** @type {HTMLElement} */ (doc.querySelector('aside'));
  const editor = /** @type {any} */ (doc.querySelector('bp-agility'));
  const at = { content, canvas: 700, top: 0 };
  /** @type {(() => void)[]} */ const sizes = [], /** @type {(() => void)[]} */ frames = [];
  Object.defineProperty(window, 'innerHeight', { value: WINDOW });
  Object.assign(window, { requestAnimationFrame: (/** @type {() => void} */ run) => frames.push(run),
    ResizeObserver: class { constructor(/** @type {() => void} */ run) { sizes.push(run); } observe() {} },
    getComputedStyle: () => ({ position: 'sticky', bottom: '0px', marginTop: '0px', maxHeight: `${CAP}px` }) });
  editor.selected = ['ask'];
  editor.getBoundingClientRect = () => ({ top: 0, bottom: at.canvas });
  const all = () => at.content;
  const high = () => Math.min(all(), parseFloat(aside.style.maxHeight) || CAP);
  const top = () => (at.top = Math.max(0, Math.min(at.top, all() - high())));
  // A browser gives these as whole numbers, also where what they measure isn't.
  const whole = (/** @type {() => number} */ read) => () => Math.round(read());
  for (const [key, get] of Object.entries({ scrollHeight: whole(all), clientHeight: whole(high),
    offsetHeight: whole(high) })) {
    Object.defineProperty(aside, key, { get });
  }
  Object.defineProperty(aside, 'scrollTop', { get: top, set: (/** @type {number} */ to) => { at.top = to; top(); } });
  aside.getBoundingClientRect = () => new window.DOMRect(0, at.canvas, 390, high());
  /** @type {any} */ (doc.querySelector('input')).getBoundingClientRect = () =>
    new window.DOMRect(0, at.canvas + 60 - top(), 300, 30);
  fitSheetToRoom(/** @type {any} */ (window), aside);
  const settle = () => {
    for (let i = 0; i < 4; i++) {
      aside.dispatchEvent(new window.Event('scroll'));
      for (const run of frames.splice(0)) run();
      for (const run of sizes) run();
    }
  };
  settle();
  return { window, doc, editor, aside, at, high, settle,
    /** The page goes under the window's edge. */
    page(/** @type {number} */ canvas) {
      at.canvas = canvas;
      window.dispatchEvent(new window.Event('scroll'));
      settle();
    },
    /** The author turns the wheel over the form. */
    wheel(/** @type {number} */ to) {
      aside.dispatchEvent(new window.Event('wheel'));
      aside.scrollTop = to;
      settle();
    },
    /** One frame, with no size told. */
    frame() { for (const run of frames.splice(0)) run(); },
    /** An edit makes what is in the form higher or lower. */
    edit(/** @type {number} */ by) { at.content += by; settle(); },
    /** One press in the form, let go again. */
    press() { for (const type of ['pointerdown', 'pointerup', 'click']) aside.dispatchEvent(new window.Event(type)); },
    focus() { /** @type {HTMLElement} */ (doc.querySelector('input')).focus(); },
    select(/** @type {string[]} */ ids) {
      editor.selected = ids;
      doc.dispatchEvent(new window.CustomEvent('bp-agility:select'));
      settle();
    },
    /** Where something in the form stands in the window, from the form's own top. */
    place: () => at.canvas - top() };
}

test('a page scrolled a little, and then an edit: the form takes the room without going to its top', (t) => {
  const form = mount(t, 900);
  form.focus();
  form.page(420);
  form.edit(-4);
  assert.equal(form.high(), 424, 'the form has the room there is');
  form.wheel(232);
  form.page(300);
  const place = form.place();
  form.edit(-10);
  assert.deepEqual([form.at.top, form.place()], [232, place], 'every button is where it was');
  assert.equal(form.high(), 544, 'and there is more of the form to see below it');
});

test('it grows no further than what is below the place it is scrolled to', (t) => {
  const form = mount(t, 700);
  form.page(420);
  form.edit(1);
  form.wheel(200);
  form.page(100);
  assert.deepEqual([form.at.top, form.high()], [200, 500], 'taller, it would have to come down');
  form.wheel(0);
  form.edit(1);
  assert.deepEqual([form.at.top, form.high()], [0, 702], 'at its top it takes all it needs');
});

test('a form nobody has touched since its block was chosen still shows all of it where it can', (t) => {
  const form = mount(t, 500);
  form.focus();
  form.aside.scrollTop = 40; // As Show from Proof leaves it.
  form.page(300);
  form.edit(1);
  assert.deepEqual([form.at.top, form.high()], [0, 501]);
  form.press();
  form.page(700);
  form.aside.scrollTop = 40;
  form.settle();
  form.page(300);
  form.edit(1);
  assert.equal(form.at.top, 40, 'after a press in it, it is the author’s');
  form.select(['title']);
  form.page(700);
  form.aside.scrollTop = 40;
  form.page(300);
  form.edit(1);
  assert.equal(form.at.top, 0, 'and the next block’s form is new');
});

test('down for a drag it is not measured, and up again it has its height in the same moment', (t) => {
  const { window, doc, editor, aside, at, high, settle, frame, page } = mount(t, 500);
  /** @type {number[]} */ const shown = [];
  keepLow(/** @type {any} */ (window), editor, aside, () => shown.push(high()));
  page(300);
  aside.style.maxHeight = '';
  const ghost = editor.appendChild(doc.createElement('div'));
  ghost.dataset.slot = 'agility-ghost';
  settle();
  assert.equal(aside.style.maxHeight, '', 'held: the form is down, and any height read now is not its own');
  const canvas = editor.appendChild(doc.createElement('div'));
  canvas.dataset.slot = 'agility-canvas';
  canvas.getBoundingClientRect = () => new window.DOMRect(0, 0, 390, at.canvas);
  const press = (/** @type {string} */ type) => canvas.dispatchEvent(new window.Event(type, { bubbles: true }));
  // The editor takes the step as it hears of the release.
  editor.addEventListener('pointerup', () => { ghost.remove(); press('bp-agility:ops'); }, { once: true });
  press('pointerdown');
  press('pointerup');
  assert.equal(aside.hasAttribute('data-low'), true);
  at.canvas = 320;
  settle();
  assert.equal(aside.style.maxHeight, '', 'and it stays so after the drop');
  press('pointerdown');
  press('pointerup');
  assert.equal(aside.hasAttribute('data-low'), false);
  assert.deepEqual([aside.style.maxHeight, high()], ['524px', 500], 'before anything is drawn');
  assert.deepEqual(shown, [500], 'and before the block is brought clear of it');
  frame();
  assert.equal(high(), 500);
});

test('a form whose height is no whole number stands still on a sharp screen too', (t) => {
  for (const part of [0, 0.25, 0.5, 0.75]) {
    const form = mount(t, 900 + part);
    form.wheel(500);
    form.page(300);
    for (let n = 0; n < 8; n++) form.settle();
    assert.equal(form.at.top, 500, `${part}`);
    assert.ok(form.high() > CAP + 60, `it took the room: ${form.high()}`);
  }
});

test('after a drag that is given up it has its height before anything is drawn', async (t) => {
  const { window, doc, editor, aside, at, settle, page } = mount(t, 900);
  keepLow(/** @type {any} */ (window), editor, aside, () => {});
  page(300);
  const ghost = editor.appendChild(doc.createElement('div'));
  ghost.dataset.slot = 'agility-ghost';
  at.canvas = 500;
  settle();
  ghost.remove();
  await null;
  await null;
  assert.equal(aside.style.maxHeight, '344px');
});
