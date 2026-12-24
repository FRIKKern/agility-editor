// The app that takes its time to answer (slow-app.mjs), drawn, with a mouse and keys that open a text as in a browser
// (test/start-writing-late.test.mjs, test/last-choice-stands.test.mjs).
import { draw, mouse, placeOf } from './drawn-page.mjs';
import { quiet, slow, view } from './slow-app.mjs';

/** @param {any} t @param {any[]} blocks */
export async function open(t, blocks) {
  const me = await slow(t, blocks), { canvas, editor } = me, { getComputedStyle } = view, hand = mouse(view, quiet);
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const touch = mouse(view, quiet, 'touch');
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  /** A letter that opens a text goes into it: the browser puts it where focus is after the key. */
  const press = async (/** @type {string} */ key, how = {}) => {
    const from = me.box(), { defaultPrevented } = await me.press(key, how);
    const opened = me.box() !== from && from.localName !== 'textarea' && me.box().localName === 'textarea';
    if (opened && !defaultPrevented && [...key].length === 1) await me.type(key);
  };
  const write = async (/** @type {string} */ letters) => { for (const letter of letters) await press(letter); };
  /** A press in the app's own list of blocks, which takes the author to one of them. */
  const list = view.document.createElement('button');
  editor.parentElement.prepend(list);
  const app = async (/** @type {string} */ id) => {
    list.onclick = () => { editor.focusBlock(id); };
    list.dispatchEvent(new view.MouseEvent('click', { bubbles: true }));
    await quiet();
  };
  return { ...me, hand, touch, node, press, write, app,
    bar: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((/** @type {HTMLElement} */ at) => !at.closest('[hidden]')).map((at) => at.textContent.trim()).join(' '),
    /** Goes to the empty block. With 'a click' its text opens; else it is chosen, and waits for the first letter. */
    async go(/** @type {string} */ id, /** @type {string} */ way) {
      if (way === 'a click') await hand.click(node(id).firstElementChild, placeOf(canvas, id, 1));
      else await app(id);
      if (way === 'Enter') await me.press('Enter');
    },
    /** A click last in the words of a text, also one that is open. */
    async back(/** @type {string} */ id) {
      const at = node(id).querySelector('textarea') ?? node(id).firstElementChild;
      await hand.click(at, placeOf(canvas, id, (at.value ?? at.textContent).length));
    },
    at: () => [me.box().closest('[data-block-id]')?.dataset.blockId, me.box().value, me.box().selectionStart],
  };
}
