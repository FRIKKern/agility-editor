// A tab whose session storage is full still saves the page, and says once, in plain colour, that Undo will not
// survive a reload; the reload then says Undo starts over. Focus stays where the author left it.
import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { findChrome } from '../scripts/lib/chrome.mjs';
import { EDITOR, openEditor, until } from '../test-support/dev-editor-tab.mjs';

const FULL = "Undo can't be kept after a reload: the browser has no room left for it.";
const LOST = 'Undo starts over: the browser had no room to keep your steps through the reload.';
const KEY = 'agility:standalone-history:v1:/api/draft';

for (const [width, height] of [[1440, 900], [390, 844]]) {
  for (const scheme of ['light', 'dark']) {
    test(`full session storage gives a plain note at ${width}×${height} in ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const { evaluate, send, shot, ready } = await openEditor(
        t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR,
      );
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await evaluate(`(() => {
        // What is read out, and not what is drawn: the line is drawn anew each time "Saving…" has covered it.
        window.said = [];
        new MutationObserver((all) => { for (const { addedNodes } of all) for (const { textContent } of addedNodes)
          if (textContent.startsWith('Undo')) said.push(textContent); })
          .observe(document.querySelector('[data-slot=agility-said-aloud]'), { childList: true });
      })()`);
      const text = (id) => evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
      const focused = () => evaluate('document.activeElement?.id || document.activeElement?.localName');
      let n = 0;
      const edit = async () => {
        const rev = await evaluate(`${EDITOR}.rev`);
        ok(await evaluate(`(() => {
          const el = ${EDITOR};
          const block = el.section.blocks.find((b) => typeof b.heading === 'string');
          return el.apply({ op: 'patch-block', id: block.id, set: { heading: 'Heading ${++n}' } }, 'Edit heading');
        })()`), 'the edit applied');
        await until(() => evaluate(`${EDITOR}.rev !== ${JSON.stringify(rev)} && ${EDITOR}.readOnly === false`),
          'the edit to save');
      };

      await edit();
      equal(await text('reset-status'), '', 'the normal case shows no note');
      ok(await evaluate(`!!sessionStorage.getItem(${JSON.stringify(KEY)})`), 'the step is kept');
      await shot('undo-kept');

      // Something else in the tab fills session storage, leaving room for a marker but not for one step.
      const room = await evaluate(`(() => {
        const key = ${JSON.stringify(KEY)};
        const step = key.length + sessionStorage.getItem(key).length;
        const room = key.length + JSON.stringify({ rev: ${EDITOR}.rev, lost: true }).length + 16;
        sessionStorage.removeItem(key);
        sessionStorage.setItem('fill-room', 'x'.repeat(room));
        let i = 0;
        for (let size = 1 << 20; size >= 1; size >>= 1) {
          try { for (;;) sessionStorage.setItem('fill-' + i++, 'x'.repeat(size)); } catch { /* next size */ }
        }
        sessionStorage.removeItem('fill-room');
        return { step, room };
      })()`);
      ok(room.room < room.step, `the room left (${room.room}) is less than one step (${room.step})`);
      const before = await focused();
      await edit();
      equal(await text('draft-error'), '', 'the page saved: no error line');
      equal(await text('reset-status'), FULL);
      equal(await focused(), before, 'focus stays where it was');
      const colour = (selector) => evaluate(`getComputedStyle(document.querySelector('${selector}')).color`);
      equal(await colour('#reset-status'), await colour('body'), 'plain text colour, not the error colour');
      await until(() => evaluate('said.length > 0'), 'the note to be read');
      await edit();
      await setTimeout(300); // words are gathered for a moment before they are read
      deepEqual(await evaluate('said'), [FULL], 'a second failed save does not announce it again');
      await shot('undo-full');

      const heading = await evaluate(`${EDITOR}.section.blocks.find((b) => typeof b.heading === 'string').heading`);
      equal((await send('Page.reload', {})).errorText, undefined);
      await ready();
      equal(await text('reset-status'), LOST);
      equal(await text('draft-error'), '');
      notEqual(await focused(), 'reset-status', 'the note does not take focus');
      equal(await evaluate(`${EDITOR}.section.blocks.find((b) => typeof b.heading === 'string').heading`), heading,
        'the page itself came back');
      await evaluate(`(() => {
        for (const key of Object.keys(sessionStorage)) if (key.startsWith('fill-')) sessionStorage.removeItem(key);
      })()`);
      await shot('undo-lost');
    });
  }
}
