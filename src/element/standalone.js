import { mountBindingPanel } from '../chrome/binding-mount.js';
import { mountBlockInspector } from '../chrome/block-inspector-row.js';
import { mount as mountBlockPalette } from '../chrome/palette-mount.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { mountSurfaceSwitch } from '../chrome/surface-switch.js';
import { mountViewport } from '../chrome/viewport-mount.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
    {
      id: 'surface-switch',
      mount({ nav, details, editor: canvas }) {
        if (!nav || !details) return;
        const surfaces = mountSurfaceSwitch(nav, details, canvas);
        return ({ section }) => surfaces.sync(section);
      },
    },
    { id: 'block-inspector', mount: mountBlockInspector },
    { id: 'binding', mount: ({ editor: el, details }) => mountBindingPanel(el, details).sync },
    // The surface switch joins the nav immediately after Reset, before the palette trigger.
    { id: 'block-palette', mount: (ctx) => { mountBlockPalette(ctx); } },
    {
      id: 'viewport',
      mount({ editor }) { mountViewport(editor); },
    },
  ]);
}
