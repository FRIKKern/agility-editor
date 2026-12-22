// LAB ONLY
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { CTRL, writing } from '../test-support/rich-writing.mjs';
test('map', { timeout: 60000 }, async (t) => {
  const p = await writing(t, 1440, 'light', 'Stalls are on the map here.'); await p.loaded();
  const F = `document.querySelector('bp-agility [role=dialog]')`;
  await p.open(1); await p.move('Home', 1); await p.move('ArrowRight', 6, SHIFT); await p.press('k', CTRL);
  await until(() => p.evaluate(`!!${F}`), 'the field');
  for (const words of ['map', 'a b', '']) {
    await p.press('a', CTRL); await p.press('Backspace'); await p.type(words); await p.press('Enter'); await sleep(300);
    t.diagnostic(`${JSON.stringify(words)} ${await p.evaluate(`${F}?.outerHTML.replace(/style="[^"]*"/g, '') ?? 'closed'`)}`);
    if (!await p.evaluate(`!!${F}`)) break;
    if (words === 'a b') await p.shot('link-field-refused');
  }
});
