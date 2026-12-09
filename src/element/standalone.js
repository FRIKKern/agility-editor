import { bootStandalone } from '../chrome/standalone-shell.js';
import { mountViewport } from '../chrome/viewport-mount.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
    {
      id: 'viewport',
      mount({ editor }) { mountViewport(editor); },
    },
  ]);
}
