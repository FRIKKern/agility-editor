// Agility as test-support/every-letter.mjs asks for a page: its own page, or an app, over a server that answers when it
// is told to (held-saves.mjs). A press is a real one: down, up, and the second click that opens a text today.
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

/** @param {any} me one of the pages in held-saves.mjs @returns {import('./every-letter.mjs').Page} */
export function agility(me) {
  const { editor } = me, doc = view.document;
  let failed = false;
  const said = () => [...doc.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join('\n');
  const ids = () => editor.section.blocks.map((/** @type {any} */ { id }) => id);
  const button = () => barButton(editor);
  // An open text stands for the block it is in. A new paragraph has no block yet, and stands below another's words.
  const words = () => editor.section.blocks.flatMap((/** @type {any} */ { id, text }) => {
    const box = editor.querySelector(`[data-block-id="${id}"] textarea`);
    const own = box && box.parentElement === box.closest('[data-block-id]').firstElementChild;
    return [...(own ? [] : [text ?? '']), ...(box ? [box.value] : [])];
  });
  return {
    words,
    async press(n) {
      const all = ids(), id = all[n % all.length];
      const find = (/** @type {string} */ what) => editor.querySelector(`[data-block-id="${id}"] ${what}`);
      await press(find('textarea') ?? find('p'));
      if (find('textarea')) return;
      await press(find('p'));
      find('p').dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await quiet();
    },
    async take(what) {
      if (what.length === 1) return me.type(what);
      const box = me.box(), { selectionStart: from, selectionEnd: to } = box;
      if (what === 'Undo' || what === 'Redo') {
        let taken = false;
        const see = (/** @type {Event} */ ev) => { taken = ev.defaultPrevented; };
        view.addEventListener('keydown', see, { once: true });
        await me.key('z', { metaKey: true, shiftKey: what === 'Redo' });
        // In a text with new words the key is the browser's own. The bar has the page's step.
        if (!taken) what === 'Undo' ? me.undo() : me.redo();
        return quiet();
      }
      await me.key(what);
      // The browser takes a letter away itself, in a text that is still open.
      if (what === 'Backspace' && box === me.box() && box.localName === 'textarea' && (from || to)) {
        box.setRangeText('', from === to ? from - 1 : from, to, 'end');
        box.dispatchEvent(new view.Event('input', { bubbles: true }));
        await quiet();
      }
    },
    told: (letter) => said().includes(letter),
    async again() {
      await me.settle();
      // The page has said that a save failed. What it says then has its own tests.
      return failed ? null : me.reopened();
    },
    happens: {
      'a save is answered': () => me.answer(),
      'every save is answered': () => me.settle(),
      'the next saves fail': () => { failed = true; me.fail('lost'); },
      'saves work again': () => me.fail(''),
      Tab: async () => {
        await me.key('Tab');
        button().focus();
        await quiet();
      },
      'a press beside the text': () => press(editor.querySelector('[data-slot=agility-canvas]')),
      'a button in the bar': () => press(button()),
      'closing the keyboard': async () => { me.box().blur(); await quiet(); },
      'the page is drawn again': async () => { editor.refreshValues(); await quiet(); },
    },
  };
}
