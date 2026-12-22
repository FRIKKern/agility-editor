// Lab only: how far each column moves when content arrives above the left one, on main's files and on the change.
import { test } from 'node:test';
import { openEditor } from '../../../test-support/dev-editor-tab.mjs';
import { PAINT, waiter } from '../../lib/keyboard-journey.mjs';
import { LATE, SURFACE } from '../../lib/preview-dock-probes.mjs';
test('columns', { timeout: 60000 }, async (t) => {
  const { evaluate } = await openEditor(t, 1440, 'light');
  await evaluate(`document.querySelector('${SURFACE('email')}').click()`);
  await waiter(evaluate)(`!!document.querySelector('#mail-preview iframe')?.getAttribute('srcdoc')`);
  console.log('COLUMNS', await evaluate(`(async () => {
    const region = document.getElementById('mail-preview');
    region.append(Object.assign(document.createElement('div'), { style: 'height: 600px' }));
    region.scrollTop = 76; await ${PAINT};
    const at = () => ['.panel', '[aria-label="Dark-mode checks"]', '[data-slot=agility-mail-stage]']
      .map((s) => Math.round((s === '.panel' ? region : region.querySelector(s)).getBoundingClientRect().top));
    const was = at(); ${LATE('mail-preview')}; await ${PAINT};
    return JSON.stringify(at().map((n, i) => n - was[i]));
  })()`));
});
