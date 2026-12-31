// A new page in headless Chrome, as an author gets it from the command line: an empty sheet with the cursor in the
// title, and on a phone one whose words wait for a finger. With real keys and a server that is slow, every letter is
// there. With AGILITY_EVIDENCE_DIR set each step is saved as a picture. The other ways in: dev-new-page-hands.test.mjs.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createNewPage } from '../src/model/new-page.js';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { cursorIn, drawn, HOLD, LAST_LINE, node, SAID, tap, TOP, WORDS } from '../test-support/new-page-tab.mjs';
import { resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard, MOD } from './lib/keyboard-journey.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 150000 };
/** The line at the window's foot, for when nothing is chosen. */
const LINE = "document.querySelector('[data-slot=agility-block-empty]').textContent";

/** @type {import('../test-support/dev-looks.mjs').LOOKS} */
const LOOKS = [[1440, 'wide', 'light', 16], [1440, 'wide', 'dark', 16], [900, 'wide', 'light', 16],
  [390, 'compact', 'light', 16], [390, 'compact', 'dark', 16], [390, 'compact', 'light', 32]];
for (const look of LOOKS.filter(([, , scheme]) => scheme === 'light')) {
  test(`${lookName(look)}: two words and a cursor, and the first letters take their place`, OPTIONS, async (t) => {
    const phone = look[0] === 390;
    const tab = await devLooks(t, createNewPage, !phone), { evaluate, wait, shot, send, sideways } = tab;
    const { press } = keyboard(send);
    const type = async (/** @type {string} */ words) => { for (const letter of words) await press(letter); };
    // The caret and the frame are as in the window an author sits at.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await tab.open(look, null);
    if (phone) {
      // Nothing is open before a finger has touched the page, so the whole top is seen.
      await wait(`${node('p1')}?.dataset.sample === 'text'`);
      await tab.still();
      const top = await evaluate(TOP);
      equal(top.open, false);
      deepEqual(['Agility', '+ Block', 'More', 'Check page'].filter((name) => !top.names.includes(name)), []);
    } else await wait(cursorIn('h1'));
    for (const [id, word] of [['h1', 'Title'], ['p1', 'Start writing']]) {
      const is = await evaluate(drawn(id));
      deepEqual([is.word, is.own], [word, '']);
      // With large text a phone's window is filled by the page's top.
      if (look[3] === 16) ok(is.whole, word);
      ok(is.contrast >= 4.5, `${word}: ${is.contrast.toFixed(2)}`);
      ok(is.high >= 20, `${word} is ${is.high} px high`);
      console.log(`SAMPLE ${lookName(look)} ${word} ${is.contrast.toFixed(2)} ${is.high}`);
    }
    // A phone has no Enter to speak of.
    const said = await evaluate(SAID);
    if (phone) equal(/Enter|Esc|Tap/.test(said), false, said);
    else equal(said, 'Enter goes on to the text.');
    equal(await evaluate(LINE), 'Choose a block to edit it here.', 'one press on the page opens a text');
    equal(await sideways(), true);
    await shot('new-1-ready');
    equal((await tab.draft()).rev, '1', 'nothing is saved');
    const live = await (await fetch(new URL('/live', tab.server.url))).text();
    equal(/Start writing|>Title</.test(live), false, 'readers get neither word');
    equal(await evaluate(`dispatchEvent(new Event('beforeunload', { cancelable: true }))`), true, 'leaving is free');

    await evaluate(HOLD);
    if (phone) await tap(tab, 'h1');
    await type('a day by the sea');
    await shot('new-2-title');
    equal(await evaluate(LAST_LINE), true, 'the title is seen to its end');
    await press('Enter');
    await wait(cursorIn('p1'));
    await type('we left at eight');
    await evaluate('go()');
    await type(' and came home');
    equal(await evaluate(`document.activeElement.value`), 'we left at eight and came home');
    await shot('new-3-writing');
    equal(await evaluate(LAST_LINE), true, 'the text is seen to its end');
    await press('Escape');
    await evaluate('go()');
    await wait(`!${EDITOR}.hasAttribute('draft-saving')`);
    await evaluate('go()');
    await wait(`fetch('/api/draft').then((r) => r.json()).then(({ section }) => section.blocks[1].text !== '')`);
    deepEqual((await tab.draft()).section.blocks.map((/** @type {any} */ b) => b.heading ?? b.text),
      ['a day by the sea', 'we left at eight and came home']);
    await shot('new-4-saved');
    // In little room Check page alone says that the page isn't checked.
    await wait(`${SAID} === '${look[0] < 1000 ? '' : 'Page not checked yet'}'`);
    // Esc is a key, so the author has keys, also on a phone.
    equal(await evaluate(LINE), 'Choose a block to edit it here. Click its words to write in the page.');

    // The title is emptied. Its word is there again, in the box and after it.
    await evaluate(`${EDITOR}.focusBlock('h1')`);
    await press('Enter');
    await press('a', MOD);
    await press('Delete');
    equal((await evaluate(drawn('h1'))).word, 'Title');
    await press('Escape');
    await evaluate('go()');
    equal(await evaluate(WORDS), JSON.stringify(['', 'we left at eight and came home']));
    deepEqual(await evaluate(drawn('h1')).then(({ word, own }) => [word, own]), ['Title', '']);
    await shot('new-5-emptied');
  });
}

for (const look of LOOKS) {
  test(`${lookName(look)}: Reset asks to start over, and gives the empty page with the cursor ready`, OPTIONS,
    async (t) => {
      const phone = look[0] === 390;
      const tab = await devLooks(t, createNewPage, !phone), { evaluate, wait, shot, still, send } = tab;
      const { press } = keyboard(send);
      if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await tab.open(look, null);
      await (phone ? tap(tab, 'h1') : wait(cursorIn('h1')));
      await send('Input.insertText', { text: 'Mine' });
      await press('Escape');
      await tab.saved('1');
      const ASKS = '#reset-dialog ui-dialog-content';
      await resetPage(evaluate, async (/** @type {string} */ at) => {
        await still();
        const asked = await evaluate(`document.querySelector('${ASKS}').hasAttribute('data-open')`);
        if (asked) {
          const seen = await evaluate(`(() => { const panel = document.querySelector('${ASKS}');
            const { bottom } = panel.getBoundingClientRect();
            return { title: panel.querySelector('[data-slot=dialog-title]').textContent, scrolled: panel.scrollTop,
              below: [...panel.querySelectorAll('button')].map((b) => b.getBoundingClientRect().bottom)
                .filter((at) => at > Math.min(bottom, innerHeight)).length }; })()`);
          deepEqual(seen, { title: 'Start over with a blank page?', scrolled: 0, below: 0 });
          await shot('new-6-start-over');
        }
        // With large text the header has scrolled away.
        if (!asked) await evaluate(`document.querySelector('${at}').scrollIntoView({ block: 'nearest' })`);
        await still();
        await tab.click(at);
      });
      await wait(cursorIn('h1'));
      equal(await evaluate(WORDS), '["",""]');
      ok((await evaluate(SAID)).startsWith('The page is blank again.'));
      await shot('new-7-blank-again');
      await press('z', MOD);
      await wait(`${WORDS} === '["Mine",""]'`);
      await wait(cursorIn('h1'));
    });
}
