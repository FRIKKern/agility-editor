// Polish window 82. With the Hero, the page's only heading, filled from a field with no value, readers get a live page
// with no heading. Check page read "Clean on Web, with gaps" and warned of nothing: the heading warning came only when
// a later heading skipped a level. Now the result warns, is never called clean, and its Show goes to the heading's
// field; Publish request still works. At 390 px and 200 % text and at 1440, light and dark, on the real check.
// Set AGILITY_EVIDENCE_DIR to a folder to keep screenshots.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { findChrome } from './lib/chrome.mjs';

const STATE = `document.getElementById('proof-state').textContent`;
const WARNING = 'Page title has no value yet, so the live page has no heading. Give it a fallback.';
const SHOW = '#proof-issues ui-button[aria-label="Show Hero on the Web canvas"] [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';

test('Check page warns when the only heading has no value, goes to its field, and still publishes', {
  skip: !findChrome(), timeout: 480000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, key, open, wait, still, shot, sideways, send, server } = tab;
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const at of LOOKS) {
    await t.test(lookName(at), async () => {
      await open(at);
      const section = createM1Page();
      section.blocks[0].binding = { field: 'title' };
      const body = JSON.stringify({ section, fields: [{ name: 'title', title: 'Page title', type: 'string' }] });
      assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
      await send('Page.reload', {});
      await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
        && !!${EDITOR}.section.blocks[0].binding && !document.querySelector('#check').hasAttribute('disabled')`);
      await evaluate('document.fonts.ready.then(() => true)');

      // By keys, as a reader would: Space on Check page, and then Show result.
      await evaluate(`document.querySelector('#check [data-slot=button]').focus()`);
      await key(' ');
      await wait(`!/^(Not checked yet|Checking)/.test(${STATE})`, 90000);
      assert.ok(await evaluate(SHOW_RESULT), 'the focus is on the result');
      const state = await evaluate(STATE);
      t.diagnostic(`state: ${state}`);
      assert.match(state, /^1 warning on Web\b/);
      assert.ok(!state.includes('Clean on Web'), 'never called clean on Web while it warns');
      assert.deepEqual(await evaluate(`[...document.querySelectorAll('#proof-issues li')]
        .map((li) => li.firstChild.textContent)`), [WARNING]);
      assert.equal(await evaluate(`${EDITOR}.isProofClean()`), true, 'a warning holds nothing');
      assert.notEqual(await evaluate(`document.querySelector('${PUBLISH}').getAttribute('aria-disabled')`), 'true',
        'Publish request is open');
      assert.equal(await sideways(), true, 'no sideways page');
      await shot('only-heading-warning');

      // Show, by keys: focus lands on the heading's field, Fill from a field, in view.
      await evaluate(`document.querySelector('${SHOW}').focus()`);
      await key('Enter');
      await wait(`!!document.activeElement?.closest('#field-binding')`);
      await still();
      const seen = await evaluate(`(() => { const r = document.activeElement.getBoundingClientRect();
        return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; })()`);
      assert.equal(seen, true, 'the field is in view');
      assert.deepEqual(await evaluate(`[...${EDITOR}.selected]`), ['h1'], 'its block is selected');
      await shot('only-heading-focus');

      // The result's own Publish request still goes: its next step counts the block readers won't see.
      await evaluate(`document.querySelector('[data-slot=agility-publish-here] ${PUBLISH}').focus()`);
      await key('Enter');
      await wait(`/^Checked: 1 block readers won’t see\\. It doesn’t block publishing\\./
        .test(document.getElementById('proof-next').textContent)`);
      assert.match(await evaluate(STATE), /^1 warning on Web\b/, 'Publish request keeps the result');
      await shot('only-heading-publish');
    });
  }
});
