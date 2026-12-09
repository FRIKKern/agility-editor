import { mountBlockInspector } from '../chrome/block-inspector-row.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { BpAgility } from './bp-agility.js';

const editor = document.querySelector('bp-agility');
if (editor instanceof BpAgility) {
  await bootStandalone(editor, [
    // Standalone panel mounts run in this order.
    { id: 'block-inspector', mount: mountBlockInspector },
  ]);
}
