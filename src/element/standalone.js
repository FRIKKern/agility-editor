import { mountMailPreview } from '../chrome/mail-preview-toggle.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { mountTuiPreview } from '../chrome/tui-preview-toggle.js';
import { mountViewport } from '../chrome/viewport-mount.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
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
    {
      id: 'viewport',
      mount({ editor }) { mountViewport(editor); },
    },
  ]);
}
