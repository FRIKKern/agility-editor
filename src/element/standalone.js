import { mountBlockInspector } from '../chrome/block-inspector-row.js';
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
    {
      id: 'viewport',
      mount({ editor }) { mountViewport(editor); },
    },
  ]);
}
