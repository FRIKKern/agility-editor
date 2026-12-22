// + Block in the standalone editor, saying what it added where the canvas's moves and Undo speak: its key note.
import { mount } from '../chrome/palette-mount.js';
import { keyNote, sayKey } from './key-note.js';

/** @param {import('../chrome/palette-mount.js').MountContext & { editor: Element }} ctx */
export function mountBlockPalette(ctx) {
  const canvas = () => /** @type {HTMLElement | null} */ (ctx.editor.querySelector('[data-slot=agility-canvas]'));
  /** Says it until the author's next edit, which has then done what it asks.
   * @param {string} text @param {boolean} [quiet] */
  function say(text, quiet) {
    sayKey(canvas(), text, quiet);
    const done = () => { if (keyNote(canvas()) === text) sayKey(canvas(), ''); };
    ctx.editor.addEventListener('bp-agility:ops', done, { once: true });
  }
  return mount({ ...ctx, say, type: (keys) => /** @type {any} */ (canvas())?.typeKeys(keys) });
}
