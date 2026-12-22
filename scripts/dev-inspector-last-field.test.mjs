// The inspector sheet after the page's last block refuses deletion, at 390, 768 and 1440 (all under 1660 px, so a
// sheet), light and dark. The refusal's note makes the pinned Apply row tall, and the page is short, so the sheet sits
// in the page under the canvas: every field shows whole, above the pinned row and in the window, without scrolling.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';

const DELETE = '.inspector [data-slot=agility-block-actions] ui-button[aria-label="Delete block"] [data-slot=button]';

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`after the last block refuses deletion, every field shows whole, ${width} ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const { evaluate, send, shot, click } = await openEditor(t, width, scheme, undefined,
        process.env.AGILITY_EVIDENCE_DIR);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await evaluate(`${EDITOR}.focusBlock('h1')`);
      for (let left = 4; left > 0; left--) {
        await evaluate(`document.querySelector('${DELETE}').scrollIntoView({ block: 'nearest' })`);
        await click(DELETE);
        for (let i = 0; i < 40 && await evaluate(`${EDITOR}.section.blocks.length`) > Math.max(left - 1, 1); i++) {
          await pause(50);
        }
      }
      await pause(300);
      await evaluate(PAINT);
      await shot('last-field');
      const sheet = await evaluate(`(() => {
        const aside = document.querySelector('.inspector');
        const row = aside.querySelector('[data-slot=agility-block-actions]').getBoundingClientRect();
        const box = aside.getBoundingClientRect();
        const fields = [...aside.querySelectorAll('[data-block-type]:not([hidden]) [data-slot=field]')]
          .filter((field) => field.getClientRects().length).map((field) => {
            const r = field.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + 4, r.bottom - 4);
            return [field.querySelector('[data-slot=field-label]').textContent, r.top >= box.top
              && (r.bottom <= row.top || r.right <= row.left)
              && r.bottom <= innerHeight && !!hit && field.contains(hit)];
          });
        return { blocks: ${EDITOR}.section.blocks.length, note: !!aside.querySelector('[id^=agility-delete-note-]')
          ?.textContent, pinned: getComputedStyle(aside).position, fields,
          wideScroll: document.documentElement.scrollWidth > innerWidth };
      })()`);
      assert.deepEqual(sheet, {
        blocks: 1, note: true, pinned: 'sticky', wideScroll: false,
        fields: [['Link text', true], ['Link URL', true], ['Link to a heading', true]],
      });
    });
  }
}
