// What an author writes on a new page is there when the page is loaded again. At 1440 px, and at 390 px with touch: a
// title and a text written with real keys (å and ø are put in as text) and saved. After a reload both stand on the
// page and in the draft.
// Set AGILITY_EVIDENCE_DIR to a folder to keep screenshots.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createNewPage } from '../src/model/new-page.js';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { cursorIn, node, tap } from '../test-support/new-page-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

const TITLE = 'Nordlys over fjorden', TEXT = 'Vi dro klokka åtte og kom hjem i mørket';
/** @type {[number, string, 'light' | 'dark', number][]} */
const LOOKS = [[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]];

for (const look of LOOKS) test(`words on a new page stand when it is loaded again, ${lookName(look)}`, {
  timeout: 150000,
}, async (t) => {
  ok(findChrome(), 'a browser');
  const phone = look[0] === 390;
  const tab = await devLooks(t, createNewPage, !phone), { evaluate, wait, shot, send } = tab;
  const { press } = keyboard(send);
  const type = async (/** @type {string} */ words) => {
    for (const letter of words) {
      if (/[a-z ]/i.test(letter)) await press(letter); else await send('Input.insertText', { text: letter });
    }
  };
  const inDraft = async () => {
    const { section } = await tab.draft(), all = JSON.stringify(section);
    ok(all.includes(TITLE), 'the title is in the draft');
    ok(all.includes(TEXT), 'the text is in the draft');
  };
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await tab.open(look, null);
  await wait(phone ? `${node('p1')}?.dataset.sample === 'text'` : cursorIn('h1'));
  await tab.still();
  if (phone) await tap(tab, 'h1');
  await type(TITLE);
  await press('Enter');
  await wait(cursorIn('p1'));
  await type(TEXT);
  await press('Escape');
  await wait(`!${EDITOR}.hasAttribute('draft-saving') && !${EDITOR}.hasAttribute('draft-unsaved')`);
  await tab.still();
  await shot('new-page-written');
  await inDraft();
  // The page before must be gone, or the wait below is answered by it.
  await evaluate('window.before = true');
  await send('Page.reload');
  await wait(`!window.before && document.readyState === 'complete' && ${EDITOR}?.readOnly === false
    && !!${node('p1')}`);
  await tab.still();
  await shot('new-page-loaded-again');
  // A text that is open for writing stands in a field; the others are plain text.
  const seen = await evaluate(`[document.querySelector('[data-slot=agility-canvas]').innerText,
    ...[...document.querySelectorAll('bp-agility textarea, bp-agility input')].map((f) => f.value)].join(' | ')`);
  equal([TITLE, TEXT].filter((words) => !seen.includes(words)).join(), '', 'both stand on the page');
  await inDraft();
});
