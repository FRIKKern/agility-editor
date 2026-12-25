// Somebody else has saved, and so has the author, in vain: Agility's own page then, with Load the newer version and
// Copy my edit. Whole, and without a browser.
import { deepEqual, ok } from 'node:assert/strict';
import { initialPage } from './field-flow-service.mjs';
import { view } from './held-saves.mjs';
import { ownPage, settled } from './own-page.mjs';

/** @param {any} t @param {any[]} [more] blocks @param {string | null} [words] what the author wrote, '' for nothing
 * in the end, or null: it is Undo reset that is refused @param {boolean} [reset] whether they have pressed Reset
 * before, so that Undo reset has a page */
export async function conflict(t, more = [], words = ' mine', reset = false) {
  const start = structuredClone(initialPage().sections[0]);
  start.blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Welcome' }, start.blocks[1], ...more];
  const p = await ownPage(t, start);
  /** @type {string[]} */ const copied = [];
  let refuses = false;
  Object.defineProperty(view.navigator, 'clipboard', { configurable: true, value: {
    async writeText(/** @type {string} */ text) { if (refuses) throw new Error('denied'); copied.push(text); } } });
  if (reset) {
    await p.write('p1', ' before');
    await p.s.settle();
    await p.reset();
    await p.s.settle();
  }
  p.s.theirs('Theirs');
  if (words === null) await p.press(p.undoButton());
  else await p.write('p1', words || ' mine');
  await p.s.settle();
  if (words === '') await p.pressBar('Undo');
  const input = (/** @type {HTMLInputElement} */ box, /** @type {string} */ value) => {
    box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
  };
  const it = { ...p, copied, refuse() { refuses = true; }, input,
    form: () => p.document.querySelector('[aria-label="Edit paragraph"][role=group]'),
    note: () => p.document.querySelector('[data-slot=agility-conflict] [role=status]').textContent,
    async click(/** @type {string} */ label) {
      /** @type {any} */ ([...p.document.querySelectorAll('ui-button')].find((each) => !each.closest('[hidden]')
        && each.getAttribute('aria-label') === label)).querySelector('[data-slot=button]').click();
      await settled();
    },
    async openForm(/** @type {string} */ value) {
      p.editor.focusBlock('p1');
      await settled();
      await it.click('Edit paragraph');
      if (value) input(p.at(), value);
      await settled();
    },
    /** Writes in a field and goes out of it. */
    async fill(/** @type {any} */ box, /** @type {string} */ value) {
      box.focus();
      input(box, value);
      await settled();
      box.blur();
      await settled();
    },
    async target() {
      p.editor.focusBlock('h1');
      await settled();
      await it.fill(p.field('anchor'), 'opening hours');
    },
    /** Presses it, and holds that nothing but the clipboard is changed by that. */
    async copy() {
      const now = () => [JSON.stringify(p.editor.section), p.asks(), p.s.page.rev, it.form()?.querySelector('textarea')
        .value, ...[...p.document.querySelectorAll('.inspector input, .inspector textarea')]
        .map((/** @type {any} */ each) => each.value)];
      const was = now();
      ok(await p.press(p.byId('copy-edit')), 'the button is there');
      deepEqual(now(), was, 'nothing is applied, closed or marked as saved');
      return copied.at(-1);
    } };
  return it;
}
