// The blank page as it opens, by touch on a phone, also with large text, and with a mouse on a wide window: the panel
// is away, nothing is over "Title", and nothing tells the author to press twice, since one tap opens the text. So it
// is after they have written and emptied the page again. With AGILITY_EVIDENCE_DIR set, each look is saved there.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { createNewPage } from '../src/model/new-page.js';
import { devLooks, EDITOR } from '../test-support/dev-looks.mjs';
import { drawn, node, SAID, WORDS } from '../test-support/new-page-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard, MOD } from './lib/keyboard-journey.mjs';

const TEXT = '[data-slot=agility-text]', TWICE = /to write\.|twice|Double-click|Choose a block/;
/** What is on the page that says something, and whether the panel or anything else is over the title. */
const SEEN = `(() => { const host = ${node('h1')}.firstElementChild, at = host.getBoundingClientRect();
  return { panel: document.querySelector('.inspector').checkVisibility({ visibilityProperty: true }),
    title: ${node('h1')}.contains(document.elementFromPoint(at.left + 20, at.top + at.height / 2)),
    words: [...document.querySelectorAll('.inspector p, [data-slot=agility-said-line] p')]
      .filter((p) => p.checkVisibility({ visibilityProperty: true })).map((p) => p.textContent.trim())
      .filter(Boolean).join(' | ') }; })()`;

for (const [name, mouse, look] of /** @type {const} */ ([
  ['at 390 px by touch', false, [390, 'compact', 'light', 16]],
  ['at 390 px by touch, 200 % text', false, [390, 'compact', 'light', 32]],
  ['at 1440 px with a mouse', true, [1440, 'wide', 'light', 16]]])) {
  test(`${name} the blank page says only Title and Start writing`, { skip: !findChrome(), timeout: 120000 },
    async (t) => {
      const { evaluate, open, send, shot, still, wait } = await devLooks(t, createNewPage, mouse);
      const { press } = keyboard(send);
      const quiet = async (/** @type {string} */ when) => {
        await still();
        const { panel, title, words } = await evaluate(SEEN);
        deepEqual([panel, title], [false, true], `${when}: the panel, and the title in sight`);
        equal(TWICE.test(words), false, `${when}: ${words}`);
        t.diagnostic(`${name}, ${when}: ${words || 'nothing'}`);
      };
      await open(/** @type {any} */ (look), null);
      await wait(`${node('p1')}?.dataset.sample === 'text'`);
      if (mouse) await wait(`document.activeElement?.matches('${TEXT}')`);
      equal((await evaluate(drawn('h1'))).word, 'Title');
      await quiet('as it opens');
      await shot('blank');
      if (mouse) {
        await press('Escape');
        await evaluate(`${EDITOR}.select([])`);
        await wait(`!document.querySelector('${TEXT}')`);
        await quiet('with nothing open');
      }
      const write = async (/** @type {string} */ to, /** @type {() => Promise<unknown>} */ how) => {
        await evaluate(`${EDITOR}.focusBlock('h1')`);
        await press('Enter');
        await wait(`document.activeElement?.matches('${TEXT}')`);
        await how();
        await press('Escape');
        await wait(`${WORDS} === '${JSON.stringify([to, ''])}' && !document.querySelector('${TEXT}')
          && !${EDITOR}.readOnly`);
      };
      await write('Mine', () => send('Input.insertText', { text: 'Mine' }));
      await write('', async () => {
        await press('a', MOD);
        await press('Delete');
      });
      await evaluate(`${EDITOR}.select([])`);
      equal((await evaluate(drawn('h1'))).word, 'Title');
      await quiet('written and emptied again');
      equal(TWICE.test(await evaluate(SAID)), false);
      await shot('emptied');
    });
}
