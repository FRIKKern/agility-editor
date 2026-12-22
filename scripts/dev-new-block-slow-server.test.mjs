// A slow server answers every save late while the author adds a block and types on, Enter for each new paragraph or
// point. No letter may be lost or change places. Headless Chrome at 1440. On main the letters typed after an Enter
// went into a box that was still waiting for its save, and were gone.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { openTyping } from '../test-support/new-block-typing.mjs';
import { findChrome } from './lib/chrome.mjs';

/** Paragraphs so short that the next one ends while the last is still being saved. */
const SHORT = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam', 'Salt', 'Soap', 'Ink', 'Rope', 'Wax'];
const LONG = ['One lamp by a door', 'two on a long shelf', 'three over a table', 'four in the hall',
  'five are at rest'];

for (const answer of [300, 1500]) {
  for (const [name, words, gap] of /** @type {const} */ ([['short', SHORT, 50], ['longer', LONG, 25]])) {
    test(`${name} texts typed at ${gap} ms a key are all there when every answer takes ${answer} ms`, {
      skip: !findChrome(), timeout: 300000,
    }, async (t) => {
      const tab = await openTyping(t, 1440, 'light');
      const run = (/** @type {string} */ what, /** @type {string} */ id, /** @type {string} */ end) =>
        t.test(what, async () => {
          await tab.late(0);
          const { before } = await tab.start();
          ok(await tab.late(answer) >= answer, 'the server answers late');
          if (id) await tab.add(id);
          else {
            await tab.focus('p1');
            await tab.press('Enter');
          }
          await tab.race((id ? '' : '\n') + words.join('\n'), gap);
          await tab.press(end);
          const blocks = await tab.settled(before.length, id === 'list' ? 1 : words.length, 60000);
          deepEqual(id === 'list' ? blocks[0].items : blocks.map(({ text }) => text), words);
          equal(await tab.asks(), false, 'nothing is left unsaved');
        });
      await run('a new Paragraph, Enter for the next', 'paragraph', 'Escape');
      await run('a new List, Enter for the next point', 'list', 'Tab');
      await run('new paragraphs after one that was there', '', 'Escape');
    });
  }
}
