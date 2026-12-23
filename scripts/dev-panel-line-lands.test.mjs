// The panel's closed line where something else than the author changes it: a photo that lands goes to its description
// also where the line has no room for that field, and after Reset the line is as low as with nothing chosen.
import { equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { DETAILS } from '../test-support/details.mjs';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { devLooks } from '../test-support/dev-looks.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';
import { ALT, openPhotoTab, query } from '../test-support/photo-tab.mjs';
import { CONFIRM_RESET, resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';

const skip = !findChrome();

test('at 760 a photo chosen in the closed line leads to its description', { skip, timeout: 120000 }, async (t) => {
  const tab = await openPhotoTab(t, undefined, 760), { evaluate, select, choose, saved } = tab;
  const [photo] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.9, width: 900, height: 600, seed: 60 }]);
  await select('img');
  await evaluate(`${query(DETAILS)}.click()`);
  equal(await evaluate(`${query(ALT)}.checkVisibility()`), false, 'the line has no room for it');
  await choose('a.jpg', photo);
  await until(() => evaluate(`document.activeElement === ${query(ALT)}`), 'focus on the description', 30000);
  ok(await evaluate(`${query(ALT)}.checkVisibility()`));
  ok(/^data:image\/jpeg/.test((await saved()).src));
});

test('at 390 with 200 % text the line is low again after Reset from two blocks', { skip, timeout: 120000 },
  async (t) => {
    const { evaluate, open, still, click, wait } = await devLooks(t);
    await open([390, 'compact', 'light', 32]);
    const high = async () => {
      await still();
      return evaluate(`${query('.inspector')}.getBoundingClientRect().height`);
    };
    const none = await high();
    await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Mine' } })`);
    await wait(`!${EDITOR}.readOnly`);
    await evaluate(`${EDITOR}.select(['h1', 'p1'])`);
    notEqual(await high(), none);
    await resetPage(evaluate, async (at) => {
      await evaluate(`${query(at)}.scrollIntoView({ block: 'nearest' })`);
      await click(at);
      if (at !== '#reset button') return;
      // With text this large the dialog scrolls, and Reset is further down in it.
      await wait(`document.querySelector('#reset-dialog [data-slot=dialog-content]').hasAttribute('data-open')`);
      await still();
      await evaluate(`${query(CONFIRM_RESET)}.scrollIntoView({ block: 'nearest' })`);
    });
    await wait(`!${EDITOR}.readOnly && !${EDITOR}.selected.length`);
    equal(await high(), none);
  });
