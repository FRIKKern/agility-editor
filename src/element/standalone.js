import { mountBindingPanel } from '../chrome/binding-mount.js';
import { mountMailPreview } from '../chrome/mail-preview-toggle.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { mountTuiPreview } from '../chrome/tui-preview-toggle.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
    // Standalone panel mounts run in this order.
    {
      id: 'mail-preview',
      mount({ nav, details }) {
        const control = nav?.lastElementChild;
        if (!control || !details) return;
        const preview = mountMailPreview(control, details);
        return ({ section }) => preview.sync(section);
      },
    },
    {
      id: 'tui-preview',
      mount({ nav, details }) {
        const control = nav?.lastElementChild;
        if (!control || !details) return;
        const preview = mountTuiPreview(control, details);
        return ({ section }) => preview.sync(section);
      },
    },
    { id: 'binding', mount: ({ editor: el, details }) => mountBindingPanel(el, details).sync },
  ]);
}
