// Agility as test-support/every-letter.mjs asks for a page: its own page, or an app, over a server that answers when it
// is told to (held-saves.mjs). A press is a real one: down, up, and the second click that opens a text today.
import assert from 'node:assert/strict';
import { mouse } from './drawn-page.mjs';
import { FIELD, fieldChange } from './every-kind-of-text.mjs';
import { quiet, view } from './held-saves.mjs';

/** One press, down and up. As a browser does, it gives focus to what is pressed, or to what holds it, unless the page
 * says no. The text that was left is put in the page once the press is over. @param {Element} at */
export async function press(at) {
  for (const type of ['pointerdown', 'pointerup']) {
    const event = new view.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
    const goes = at.dispatchEvent(Object.assign(event, { isPrimary: true, pointerId: 1 }));
    if (type === 'pointerdown' && goes && at.isConnected) {
      /** @type {HTMLElement | null} */ (at.closest('[tabindex], button:not([disabled]), textarea'))?.focus();
    }
    await quiet();
  }
  await new Promise((done) => { setTimeout(done, 2); });
}
/** A button in the editor's bar that does nothing itself. The bar's own are not drawn as buttons without a browser.
 * @param {Element} editor @returns {HTMLButtonElement} */
export function barButton(editor) {
  const bar = editor.querySelector('[data-slot=agility-bar]'), known = bar?.querySelector('button[data-test]');
  const button = /** @type {HTMLButtonElement} */ (known ?? view.document.createElement('button'));
  button.dataset.test = '';
  bar?.append(button);
  return button;
}

/** The same page where no letter may be lost, also when the author is told of it.
 * @param {import('./every-letter.mjs').Page} page @returns {import('./every-letter.mjs').Page} */
export const losesNone = (page) => ({ ...page, told: () => false });
/** How the page says that not all is saved. */
const UNSAVED = /not saved|isn’t confirmed|unsaved/i;

/** @param {any} me one of the pages in held-saves.mjs @param {{ once?: boolean }} [how] `once`: a text is opened by
 * one click with the mouse, and what is typed next is typed at once
 * @returns {import('./every-letter.mjs').Page} */
export function agility(me, { once = false } = {}) {
  const { editor } = me, doc = view.document;
  let fails = false;
  const said = () => [...doc.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join('\n');
  const ids = () => editor.section.blocks.map((/** @type {any} */ { id }) => id);
  const button = () => barButton(editor);
  let changes = 0;
  /** Another value in the field that fills two paragraphs. Both show it at once. */
  const change = async () => {
    const value = `Value ${++changes}`;
    assert.ok(editor.apply(fieldChange(editor, value), 'Edited a field'));
    await quiet();
    const shown = editor.section.blocks.filter((/** @type {any} */ at) => at.binding?.field === FIELD)
      .map((/** @type {any} */ { id }) => editor.querySelector(`[data-block-id="${id}"] p`)?.textContent);
    assert.deepEqual(shown, [value, value], 'the field shows the same everywhere');
  };
  /** The words of each block, wherever its kind has them. @param {any} section @returns {string[]} */
  const wordsIn = (section) => section.blocks.map((/** @type {any} */ at) =>
    String((at.type === 'heading' ? at.heading : at.type === 'figure' ? at.caption : at.type === 'action' ? at.label
      : at.text) ?? ''));
  // An open text stands for the block it is in. A new paragraph has no block yet, and stands below another's words.
  const rows = () => {
    const stored = wordsIn(editor.section);
    return ids().flatMap((/** @type {string} */ id, /** @type {number} */ i) => {
      const box = editor.querySelector(`[data-block-id="${id}"] textarea`), own = box && !('draft' in box.dataset);
      return [...(own ? [] : [{ words: stored[i], box: null }]), ...(box ? [{ words: box.value, box }] : [])];
    });
  };
  /** Puts `text` where the caret is, as a browser does when the page has not said no. @param {any} box
   * @param {string} text @param {number} [from] @param {number} [to] */
  const put = async (box, text, from = box.selectionStart, to = box.selectionEnd) => {
    box.setRangeText(text, from, to, 'end');
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await quiet();
  };
  return {
    words: () => rows().map(({ words }) => words),
    at() {
      const box = me.box(), all = rows(), text = all.findIndex((at) => at.box === box);
      if (text < 0) return null;
      const { type } = editor.section.blocks.find((/** @type {any} */ { id }) =>
        id === box.closest('[data-block-id]').dataset.blockId);
      return { text, from: box.selectionStart, to: box.selectionEnd, closed: box.readOnly || box.disabled,
        single: !('draft' in box.dataset) && !['paragraph', 'quote'].includes(type) };
    },
    mark: (from, to) => me.box().setSelectionRange(from, to),
    async paste(words) {
      const box = me.box();
      const event = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { files: [], types: ['text/plain'], getData: () => words } });
      if (!box.dispatchEvent(event) || box.localName !== 'textarea' || box.readOnly) return;
      if (box.dispatchEvent(new view.InputEvent('beforeinput', { bubbles: true, cancelable: true, data: words,
        inputType: 'insertFromPaste' }))) await put(box, words);
    },
    async press(n) {
      const all = ids().filter((/** @type {string} */ id) => editor.section.blocks.some((/** @type {any} */ at) =>
        at.id === id && at.type !== 'divider' && !at.binding)), id = all[n % all.length];
      const find = (/** @type {string} */ what) => editor.querySelector(`[data-block-id="${id}"] ${what}`);
      // A press is tried on a paragraph. What else has words is opened with Enter.
      if (editor.section.blocks.find((/** @type {any} */ at) => at.id === id).type !== 'paragraph') return me.open(id);
      if (once) return mouse(view, quiet).click(find('textarea') ?? find('p'));
      await press(find('textarea') ?? find('p'));
      if (find('textarea')) return undefined;
      await press(find('p'));
      find('p').dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      return quiet();
    },
    async take(what) {
      const box = me.box(), { selectionStart: from, selectionEnd: to } = box, writes = box.localName === 'textarea';
      if (what.length === 1) {
        /** @param {string} type @param {any} Kind @param {object} props */
        const goes = (type, Kind, props) =>
          box.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, ...props }));
        if (goes('keydown', view.KeyboardEvent, { key: what }) && writes && !box.readOnly && !box.disabled
          && goes('beforeinput', view.InputEvent, { data: what, inputType: 'insertText' })) await me.type(what);
        return quiet();
      }
      if (what === 'Left') {
        await me.key('ArrowLeft');
        const left = from === to ? Math.max(0, from - 1) : from;
        if (writes && box === me.box()) box.setSelectionRange(left, left);
        return undefined;
      }
      if (what === 'Undo' || what === 'Redo') {
        let taken = false;
        const see = (/** @type {Event} */ ev) => { taken = ev.defaultPrevented; };
        view.addEventListener('keydown', see, { once: true });
        await me.key('z', { metaKey: true, shiftKey: what === 'Redo' });
        // In a text with new words the key is the browser's own. The bar has the page's step.
        if (!taken) what === 'Undo' ? me.undo() : me.redo();
        return quiet();
      }
      /** @type {Event | undefined} */ let pressed;
      view.addEventListener('keydown', (/** @type {Event} */ ev) => { pressed = ev; }, { once: true, capture: true });
      await me.key(what);
      if (pressed?.defaultPrevented || box !== me.box() || !writes || box.readOnly) return undefined;
      // The browser does these itself, in a text that is still open, with what is marked once the key is through.
      const { selectionStart: a, selectionEnd: b } = box;
      if (what === 'Backspace' && b) return put(box, '', a === b ? a - 1 : a, b);
      if (what === 'Delete' && a < box.value.length) return put(box, '', a, a === b ? b + 1 : b);
      return what === 'Enter' ? put(box, '\n') : undefined;
    },
    steps: ['a field is written in Details', 'a field changes by itself'],
    told: (letter) => said().includes(letter),
    async again() {
      await me.settle();
      if (!fails && me.unsaved()) {
        // The save that failed is not sent again by itself, but with the next change.
        const { id, tone } = editor.section.blocks.find((/** @type {any} */ { type }) => type === 'paragraph');
        const set = { tone: tone === 'lead' ? 'body' : 'lead' };
        assert.ok(editor.apply({ op: 'paragraph-content', id, tone: true, set }, 'Changed'), 'the change is taken');
        await me.settle();
        assert.ok(!me.unsaved(), 'the next change is saved, and the words with it');
      }
      // Agility's own page says it in words. An app is told that it holds something unsaved, and says it itself.
      const told = editor.draftStore ? UNSAVED.test(said()) : me.unsaved();
      if (fails && me.unsaved()) return told ? null : [];
      await me.reopened();
      return wordsIn(/** @type {any} */ (doc.querySelector('bp-agility')).section);
    },
    happens: {
      'a save is answered': () => me.answer(),
      'every save is answered': () => me.settle(),
      'the next saves fail': () => { fails = true; me.fail('lost'); },
      'saves work again': () => { fails = false; me.fail(''); },
      Tab: async () => {
        await me.key('Tab');
        button().focus();
        await quiet();
      },
      'a press beside the text': () => press(editor.querySelector('[data-slot=agility-canvas]')),
      'a button in the bar': () => press(button()),
      'closing the keyboard': async () => { me.box().blur(); await quiet(); },
      'a field is written in Details': async () => { await press(button()); await change(); },
      'a field changes by itself': change,
      'the page is drawn again': async () => { editor.refreshValues(); await quiet(); },
    },
  };
}
