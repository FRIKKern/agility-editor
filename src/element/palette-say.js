// + Block in the standalone editor, saying what it added where the canvas's moves and Undo speak: its key note.
import { mount } from '../chrome/palette-mount.js';
import { mountPanelAdd } from '../chrome/panel-add.js';
import { mountPanelAway } from '../chrome/panel-away.js';
import { mountPanelLine } from '../chrome/panel-line.js';
import { mountWriteHint } from '../chrome/write-hint.js';
import { shortOf } from '../chrome/said-fit.js';
import { keepsWords } from './keeps-words.js';
import { sayKey } from './key-note.js';

/** Also puts a second + Block in the inspector, when there is one.
 * @param {import('../chrome/palette-mount.js').MountContext & { editor: Element, inspector?: Element | null }} ctx */
export function mountBlockPalette(ctx) {
  const canvas = () => /** @type {HTMLElement | null} */ (ctx.editor.querySelector('[data-slot=agility-canvas]'));
  const say = (/** @type {string} */ text) => sayKey(canvas(), text, { short: shortOf(text) });
  const palette = mount({ ...ctx, say });
  mountPanelAdd(ctx, palette);
  mountPanelLine({ ...ctx, say, popover: palette.popover, keeps: keepsWords(ctx.editor, ctx.inspector) });
  mountPanelAway(ctx);
  if (ctx.inspector) mountWriteHint(ctx.doc, ctx.editor);
  return palette;
}
