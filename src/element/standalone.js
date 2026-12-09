import { mount as mountBlockPalette } from '../chrome/palette-mount.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { mountSurfaceSwitch } from '../chrome/surface-switch.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
    // Mount the surface switch before the palette so Reset is still the last nav child.
    {
      id: 'surface-switch',
      mount({ nav, details, editor: canvas }) {
        if (!nav || !details) return;
        const surfaces = mountSurfaceSwitch(nav, details, canvas);
        return ({ section }) => surfaces.sync(section);
      },
    },
    { id: 'block-palette', mount: (ctx) => { mountBlockPalette(ctx); } },
  ]);
}
