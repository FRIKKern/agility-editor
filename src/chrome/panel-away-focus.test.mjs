// While the author writes, the panel, Proof and Fill from a field are away. A button that leads to a field there gets
// there, and what is told as wrong is seen. Over the real editor (test-support/panel-page.mjs).
import { equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { panelPage } from '../../test-support/panel-page.mjs';
import { focusBinding, focusDifference } from './difference-focus.js';
import { mountPanelAway } from './panel-away.js';

/** @param {import('node:test').TestContext} t @param {Record<string, object>} [set] */
function open(t, set) {
  const i = panelPage(t, set), { doc, editor } = i, win = /** @type {any} */ (doc.defaultView);
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  // As in a browser: what isn't seen takes no focus.
  const proto = win.HTMLElement.prototype, focus = proto.focus;
  t.after(() => { proto.focus = focus; });
  proto.focus = function (/** @type {any} */ how) {
    if (win.getComputedStyle(this).visibility !== 'hidden') focus.call(this, how);
  };
  const make = (/** @type {string} */ tag, /** @type {Record<string, string>} */ attrs,
    /** @type {(Element | string)[]} */ ...kids) => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...kids);
    return node;
  };
  const show = make('button', { 'data-slot': 'button' }, 'Show');
  const wrong = make('p', { role: 'alert' });
  const field = make('input', { 'data-slot': 'input' });
  /** Proof with an answer, and Fill from a field. */
  /** @type {Element} */ (doc.querySelector('main')).append(make('div', { class: 'details' },
    make('section', { class: 'panel' }, make('p', { id: 'proof-status', tabindex: '0' }, '1 issue'), show),
    make('section', { class: 'panel', id: 'field-binding' }, field, wrong)));
  const fire = (/** @type {Element} */ at, /** @type {string} */ type) =>
    at.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true }));
  return { ...i, win, aside, fire, show, wrong, field,
    mount: () => mountPanelAway({ doc, editor, inspector: aside }),
    text: () => /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-text]')),
    away: (/** @type {string} */ at = '.inspector') =>
      /** @type {HTMLElement} */ (doc.querySelector(at)).style.visibility === 'hidden',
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
    let to = () => { i.editor.focusBlock('img'); focusDifference(i.aside, { fix: 'alt' }, () => {}); };
    i.show.addEventListener('click', () => to());
    await i.begin('p1');
    equal(i.away('#field-binding'), true);
    equal(i.away('.details .panel'), false, 'the answer is left');
    await i.mouse(i.show);
    equal(i.doc.activeElement?.getAttribute('name'), 'alt');
    equal(i.away(), false);
    to = () => focusBinding(i.doc);
    await i.begin('p1');
    equal(i.away('#field-binding'), true);
    await i.mouse(i.show);
    equal(i.doc.activeElement?.id, 'field-binding');
    equal(i.away('#field-binding'), false);
  });

test('a button that leaves the text open gets there too, and one that leads nowhere brings nothing back', async (t) => {
  const i = open(t);
  i.mount();
  await i.begin('p1');
  i.show.click();
  ok(i.text());
  equal(i.away(), true);
  equal(i.away('#field-binding'), true);
  i.show.addEventListener('click', (event) => {
    event.stopPropagation();
    focusBinding(i.doc);
  });
  i.show.click();
  equal(i.doc.activeElement?.id, 'field-binding');
  await sleep(5);
  equal(i.away('#field-binding'), false);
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
  equal(i.away('#field-binding'), true);
  i.wrong.textContent = 'It was not made.';
  await sleep(5);
  equal(i.away('#field-binding'), false);
});

test('a press whose end never came leaves nothing away, and a field that is gone holds nothing back', async (t) => {
  const i = open(t);
  i.mount();
  await i.begin('p1');
  i.fire(i.text(), 'pointerdown');
  i.key(i.text(), 'Escape');
  await sleep(20);
  equal(i.away(), false);
  i.aside.append(i.field);
  i.fire(i.field, 'compositionstart');
  await i.begin('p1');
  equal(i.away(), false, 'words are being composed there');
  i.field.remove();
  await sleep(5);
  equal(i.away(), true);
});
