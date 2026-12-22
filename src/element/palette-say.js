// + Block in the standalone editor, saying what it added where the canvas's moves and Undo speak: its key note.
import { mount } from '../chrome/palette-mount.js';
import { sayKey } from './key-note.js';

/** @param {import('../chrome/palette-mount.js').MountContext & { editor: Element }} ctx */
export function mountBlockPalette(ctx) {
  const canvas = () => /** @type {HTMLElement | null} */ (ctx.editor.querySelector('[data-slot=agility-canvas]'));
  return mount({ ...ctx, say: (text, quiet) => sayKey(canvas(), text, quiet),
    type: (keys) => /** @type {any} */ (canvas())?.typeKeys(keys) });
}
