import { bootStandalone } from '../chrome/standalone-shell.js';
import { mount as mountBlockPalette } from '../chrome/palette-mount.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
    // Standalone panel mounts run in this order.
    { id: 'block-palette', mount: (ctx) => { mountBlockPalette(ctx); } },
  ]);
}
