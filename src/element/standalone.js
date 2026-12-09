import { mountBindingPanel } from '../chrome/binding-mount.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
    // Standalone panel mounts run in this order.
    { id: 'binding', mount: ({ editor: el, details }) => mountBindingPanel(el, details).sync },
  ]);
}
