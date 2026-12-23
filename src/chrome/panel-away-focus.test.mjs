// While the author writes, the panel, Proof and Fill from a field are away. A button that leads to a field there gets
// there, and what is told as wrong is seen. Over the real editor (test-support/panel-page.mjs).
import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { wholePage } from '../../test-support/whole-page.mjs';
import { focusBinding, focusDifference } from './difference-focus.js';
import { mountPanelAway } from './panel-away.js';

/** @param {import('node:test').TestContext} t @param {Record<string, object>} [set] */
function open(t, set) {
  /** What Show does. */ const to = { go: (/** @type {string} */ id, /** @type {string} */ fix) => {
    i.editor.focusBlock(id);
    focusDifference(i.aside, { fix }, () => {});
  } };
  const i = wholePage(t, set, (id, _, fix = '') => to.go(id, fix)), { doc, editor, aside, parts } = i;
  const win = /** @type {any} */ (doc.defaultView);
  // As in a browser: what isn't seen takes no focus.
  const proto = win.HTMLElement.prototype, focus = proto.focus;
  t.after(() => { proto.focus = focus; });
  proto.focus = function (/** @type {any} */ how) {
    if (win.getComputedStyle(this).visibility !== 'hidden') focus.call(this, how);
  };
  const fire = (/** @type {Element} */ at, /** @type {string} */ type) =>
    at.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true }));
  return { ...i, win, to, fire,
    mount: () => mountPanelAway({ doc, editor, inspector: aside }),
    text: () => /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-text]')),
    away: (/** @type {keyof typeof parts} */ which = 'panel') => parts[which].style.visibility === 'hidden',
    /** Proof has found a picture without a description, and shows it with its own button. */
    show() {
      i.proof.showBundle(/** @type {any} */ ({ section: editor.section }), /** @type {any} */ ({
        bundle: { status: 'fail', laws: [{ id: 'missing-alt', status: 'fail', measured: 1 }], diffs: [] },
        findings: [{ law: 'missing-alt', blockId: 'img' }] }));
      return /** @type {HTMLElement} */ (parts.proof.querySelector('#proof-issues [data-slot=button]'));
    },
    async begin(/** @type {string} */ id) {
      editor.focusBlock(id);
      fire(/** @type {Element} */ (doc.querySelector(`[data-block-id=${id}]`)), 'dblclick');
      await sleep(5);
      ok(doc.querySelector('[data-slot=agility-text]'), 'the text is open');
    },
    /** A mouse press as a browser gives it: the button takes the focus, which closes the text, and the click comes as
     * the button is let go. @param {HTMLElement} button */
    async mouse(button) {
      fire(button, 'pointerdown');
      button.focus();
      await sleep(20);
      fire(button, 'pointerup');
      button.click();
      await sleep(20);
    } };
}

test('Go to Alt text, pressed while a text is open, gets to the field', async (t) => {
  const i = open(t, { img: { src: 'https://a.example/a.png', alt: 'Old words', caption: 'Old caption' } });
  i.mount();
  i.select('img');
  i.press('Details');
  i.type('src', 'https://a.example/b.png');
  i.box('src').blur();
  i.press('Details');
  await i.begin('img');
  await i.mouse(/** @type {HTMLElement} */ (i.button('Go to')));
  equal(i.doc.activeElement?.getAttribute('name'), 'alt');
  equal(i.away(), false);
});

test('Show in Proof, pressed while a text is open, gets to the field, in the panel and in Fill from a field',
  async (t) => {
    const i = open(t);
    i.mount();
    const show = i.show();
    await i.begin('p1');
    equal(i.away('fill'), true);
    equal(i.away('proof'), false, 'the answer is left');
    await i.mouse(show);
    equal(i.doc.activeElement?.getAttribute('name'), 'alt');
    equal(i.away(), false);
    i.to.go = () => focusBinding(i.doc);
    await i.begin('p1');
    equal(i.away('fill'), true);
    await i.mouse(show);
    equal(i.parts.fill.contains(i.doc.activeElement), true);
    equal(i.away('fill'), false);
  });

test('a button that leaves the text open gets there too, and one that leads nowhere brings nothing back', async (t) => {
  const i = open(t);
  i.mount();
  const show = i.show();
  i.to.go = () => {};
  await i.begin('p1');
  show.click();
  ok(i.text());
  equal(i.away(), true);
  equal(i.away('fill'), true);
  show.addEventListener('click', (event) => event.stopPropagation());
  i.to.go = () => focusBinding(i.doc);
  show.click();
  equal(i.parts.fill.contains(i.doc.activeElement), true);
  await sleep(5);
  equal(i.away('fill'), false);
});

/** The Tab stops after the text that can take the focus. @param {ReturnType<typeof open>} i */
const stops = (i) => [...i.main.querySelectorAll('a[href], input, textarea, [tabindex], [data-slot$=button]')]
  .filter((node) => i.text().compareDocumentPosition(node) & 4 && node.getAttribute('tabindex') !== '-1'
    && !node.closest('[disabled]:not([focusable-when-disabled]), [hidden]')
    && i.win.getComputedStyle(node).visibility !== 'hidden');

test('Tab from the text finds what comes after it, Go to Check page first, and what is not wanted goes again',
  async (t) => {
    const i = open(t);
    i.mount();
    await i.begin('p1');
    equal(stops(i).length, 0);
    i.key(i.text(), 'Tab');
    equal(stops(i)[0]?.textContent, 'Go to Check page');
    ok(stops(i).length > 5);
    await sleep(5);
    ok(i.text(), 'the focus went nowhere');
    equal(stops(i).length, 0, 'and all of it is away again');
    i.key(i.text(), 'Tab');
    const first = /** @type {HTMLElement} */ (stops(i)[0]);
    first.tabIndex = 0; // as BarkUI makes it
    first.focus();
    await sleep(20);
    equal(i.doc.activeElement?.textContent, 'Go to Check page');
    equal(i.text(), null);
    equal(i.away(), false);
    await i.begin('p1');
    i.text().dispatchEvent(new i.win.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    await sleep(5);
    equal(stops(i).length, 0, 'Shift+Tab goes the other way');
  });

test('a photo that fails while the author writes is seen, and so is what is wrong in Fill from a field', async (t) => {
  const i = open(t);
  i.mount();
  i.select('img');
  i.press('Details');
  const file = /** @type {HTMLInputElement} */ (i.aside.querySelector('input[type=file]'));
  /** @type {() => void} */ let read = () => {};
  const { FileReader } = i.win;
  t.after(() => { i.win.FileReader = FileReader; });
  i.win.FileReader = class {
    addEventListener(/** @type {string} */ name, /** @type {() => void} */ then) { if (name === 'load') read = then; }
    readAsArrayBuffer() { /** @type {any} */ (this).result = new ArrayBuffer(3); }
  };
  Object.defineProperty(file, 'files', { value: [new i.win.File(['x'], 'me.png', { type: 'image/png' })] });
  i.fire(file, 'change');
  await sleep(20);
  await i.begin('img');
  equal(i.away(), false, 'it is being read');
  read();
  await sleep(50);
  ok(i.text());
  match(i.aside.querySelector('[data-block-type=figure] p[role=alert]')?.textContent ?? '', /could not be opened/);
  equal(i.away(), false, 'and what went wrong stays in sight');
  equal(i.away('fill'), true);
  /** @type {Element} */ (i.parts.fill.querySelector('section > p[role=status]')).textContent = 'It was not made.';
  await sleep(5);
  equal(i.away('fill'), false);
});

test('a press whose end never came leaves nothing away, and a field that is gone holds nothing back', async (t) => {
  const i = open(t);
  i.mount();
  await i.begin('p1');
  i.fire(i.text(), 'pointerdown');
  i.key(i.text(), 'Escape');
  await sleep(20);
  equal(i.away(), false);
  const field = i.box('text').cloneNode();
  i.aside.append(field);
  i.fire(/** @type {Element} */ (field), 'compositionstart');
  await i.begin('p1');
  equal(i.away(), false, 'words are being composed there');
  /** @type {Element} */ (field).remove();
  await sleep(5);
  equal(i.away(), true);
});

test('with nothing chosen Tab from the page finds Go to Check page first, as before', async (t) => {
  const i = open(t);
  i.mount();
  equal(i.away(), true);
  const canvas = /** @type {HTMLElement} */ (i.doc.querySelector('[data-slot=agility-canvas]'));
  canvas.focus();
  canvas.dispatchEvent(new i.win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  equal(i.away(), false);
  const first = /** @type {HTMLElement} */ (i.aside.querySelector('#check-skip [data-slot=button]'));
  first.tabIndex = 0; // as BarkUI makes it
  first.focus();
  await sleep(5);
  equal(i.away(), false, 'it stays while it has the focus');
  first.blur();
  await sleep(5);
  equal(i.away(), true);
});

test('from the panel, with a text still open, Tab goes on to Proof, also as Option+Tab', async (t) => {
  const i = open(t), text = i.doc.createElement('p');
  i.mount();
  i.select('p1');
  text.dataset.slot = 'agility-text'; // as Edit paragraph, which stays open when the focus leaves it
  i.editor.append(text);
  const last = /** @type {HTMLElement} */ (i.button('Details'));
  last.tabIndex = 0;
  await sleep(5);
  i.doc.dispatchEvent(new i.win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  last.focus();
  await sleep(5);
  equal(i.away(), false);
  equal(i.away('proof'), true);
  for (const altKey of [false, true]) {
    last.dispatchEvent(new i.win.KeyboardEvent('keydown', { key: 'Tab', altKey, bubbles: true }));
    equal(i.away('proof'), false);
    await sleep(5);
    equal(i.away('proof'), true, 'it was not wanted');
  }
});

/** A press as a mouse or a finger gives it, at one place in the window. @param {ReturnType<typeof open>} i
 * @param {Element} at @param {string[]} types @param {number} [x] */
const hand = (i, at, types, x = 100) => { for (const type of types) at.dispatchEvent(
  new i.win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 800 })); };
const DOWN = ['pointerdown', 'mousedown'], UP = ['pointerup', 'mouseup', 'click'];

test('the second press of a double-click never meets the panel that the first one brings', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  const had = i.doc.createElement('p');
  had.tabIndex = 0;
  i.main.append(had);
  had.focus();
  hand(i, words, DOWN);
  had.blur(); // the press takes the focus from where it was
  i.select('p1');
  await sleep(20);
  equal(i.away(), true, 'the first press is down');
  let scrolled = 0;
  const { scrollBy } = i.win;
  t.after(() => { i.win.scrollBy = scrollBy; });
  i.win.scrollBy = words.scrollIntoView = () => { scrolled++; };
  i.aside.getBoundingClientRect = () => /** @type {any} */ ({ top: -50 }); // the block is under it
  i.aside.style.position = 'sticky';
  hand(i, words, UP);
  await sleep(150);
  equal(i.away(), true, 'a second press may still come');
  equal(scrolled, 0, 'and it finds the words where they were');
  hand(i, words, DOWN);
  await sleep(350);
  equal(i.away(), true, 'and it is down');
  hand(i, words, UP);
  i.fire(words, 'dblclick');
  await sleep(350);
  ok(i.text());
  equal(i.away(), true, 'the text is open');
});

test('a slower second press, where the panel has come up, is no press on it. Elsewhere, or later, it is', async (t) => {
  const i = open(t), words = /** @type {Element} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  const first = async () => {
    i.select();
    await sleep(5);
    equal(i.away(), true);
    hand(i, words, DOWN);
    i.select('p1');
    hand(i, words, UP);
    await sleep(340);
    equal(i.away(), false);
  };
  await first();
  hand(i, i.button('Delete block'), [...DOWN, ...UP]);
  ok(i.block('p1'), 'nothing is deleted');
  hand(i, i.button('Details'), [...DOWN, ...UP], 300);
  equal(i.open(), true, 'a press at another place counts');
  i.press('Details');
  await first();
  await sleep(500);
  hand(i, i.button('Details'), [...DOWN, ...UP]);
  equal(i.open(), true, 'and so does a later one');
});

test('chosen by key it comes at once, also right after a press', async (t) => {
  const i = open(t), words = /** @type {HTMLElement} */ (i.doc.querySelector('[data-block-id=p1]'));
  i.mount();
  hand(i, words, [...DOWN, ...UP]);
  i.key(words, 'ArrowDown');
  i.select('p1');
  await sleep(5);
  equal(i.away(), false);
});
