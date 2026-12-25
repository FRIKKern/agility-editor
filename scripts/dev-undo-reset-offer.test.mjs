// Where Undo reset is offered, and what it asks, in headless Chrome: in the bar right after a Reset, in More after
// the next edit, with a question before it takes what was written since. A Reset without an answer says that it isn't
// clear.
// With AGILITY_EVIDENCE_DIR set each place is saved as a picture, wide and on a phone.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { loadLoses, resetLoses, undoLoses } from '../src/chrome/lost-words.js';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { MORE, resetPage } from '../test-support/reset.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';

/** Every question there is, by the button that says yes: what is begun, and whether an older page is kept. */
const ALL = [false, true].flatMap((words) => [false, true].flatMap((picture) => [false, true].map((kept) =>
  ({ held: { words, picture }, kept }))));
const QUESTIONS = [...ALL.map(({ held, kept }) => ['reset', resetLoses('17 blocks', held, kept)]),
  ...ALL.map(({ held }) => ['undo', undoLoses(held)]),
  ...[false, true].flatMap((copied) => [true, false].flatMap((mine) => ALL.map(({ held, kept }) =>
    ['load', loadLoses(mine, held, kept, copied && held.words)])))]
  .filter(([, text], i, all) => text && all.findIndex(([, other]) => other === text) === i);
/** Both at once take more lines than a phone has for so large a text: there the dialog scrolls. */
const SCROLLS = (/** @type {string} */ text) => /picture/.test(text) && /applied/.test(text);

const OPTIONS = { skip: !findChrome(), timeout: 150000 };
const HERE = '#undo-reset [data-slot=button]', THERE = '#undo-reset-more [data-slot=button]';
const YES = 'ui-dialog-close[value=undo] button', FORM = '[aria-label="Edit paragraph"][role=group] textarea';
const ASKS = 'ui-dialog-content:not([hidden]) [data-slot=dialog-description]';
const QUESTION = `document.querySelector('${ASKS}')?.textContent`;
/** What the bar's place for messages shows. */
const SHOWN = `[...document.querySelectorAll('[data-slot=agility-said-line] p')].filter((p) => p.checkVisibility())
  .map((p) => p.textContent).filter(Boolean).join(' | ')`;
/** Whether it is drawn whole in the window, and a press would reach it. @param {string} at */
const whole = (at) => `(() => { const node = document.querySelector('${at}'), r = node?.getBoundingClientRect();
  if (!r || r.height < 9) return false;
  return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    && node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })()`;
/** How the server answers from here on: \`hold\` keeps saves waiting, \`lost\` stores and gives no answer. */
const SERVER = `(() => { const real = fetch; window.how = ''; window.go = () => {};
  window.fetch = async (to, init) => {
    if (!init?.method) return real(to, init);
    if (window.how === 'hold') await new Promise((done) => { window.go = done; });
    const answer = await real(to, init);
    if (window.how === 'lost') throw new TypeError('Failed to fetch');
    return answer; }; })()`;

for (const look of /** @type {import('../test-support/dev-looks.mjs').LOOKS} */ ([[1440, 'wide', 'light', 16],
  [390, 'compact', 'light', 16], [390, 'compact', 'dark', 32]])) {
  test(`${lookName(look)}: Undo reset in the bar, then in More, and what it asks`, OPTIONS, async (t) => {
    const tab = await devLooks(t), { evaluate, wait, still, shot } = tab, { press } = keyboard(tab.send);
    const click = async (/** @type {string} */ at) => {
      await evaluate(`document.querySelector('${at}').scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
      await still();
      await tab.click(at);
    };
    const edit = (/** @type {string} */ text) => evaluate(
      `${EDITOR}.apply({ op: 'patch-block', id: ${EDITOR}.section.blocks[1].id, set: { text: '${text}' } }, 'Edited')`);
    const saved = () => wait(`!${EDITOR}.readOnly`);
    const openMore = async () => { await click(MORE); await wait(whole(THERE)); };
    const words = () => evaluate(`JSON.stringify(${EDITOR}.section.blocks)`);
    await tab.open(look, longArticle(1));
    await evaluate(SERVER);
    const before = await words();

    await resetPage(evaluate, click);
    await saved();
    await wait(`${SHOWN}.startsWith('The page is back to its')`);
    await shot('offer-1-after-reset');
    ok(await evaluate(whole(HERE)), 'in the bar, beside what Reset says');

    // The next edit takes it to More, and "Saving…" has the bar's place.
    await evaluate(`window.how = 'hold'; scrollTo(0, 0)`);
    ok(await edit('Written after the reset.'));
    await wait(`${SHOWN} === 'Saving…'`);
    await shot('offer-2-saving');
    equal(await evaluate(`document.querySelector('#undo-reset').hidden`), true);

    // Pressed during the save it asks at once, and is done when the save has ended.
    await openMore();
    await shot('offer-3-in-more');
    await click(THERE);
    await wait(QUESTION);
    await shot('offer-4-question');
    equal(await evaluate(QUESTION), 'The page from before Reset comes back. What you have written since will be lost. '
      + 'This can’t be undone.');
    await press('Escape');
    await wait(`!${QUESTION}`);
    equal(await evaluate(`document.activeElement === document.querySelector('${MORE}')`), true, 'Escape goes to More');
    await openMore();
    await click(THERE);
    await wait(QUESTION);
    await click(YES);
    await wait(`/undone when the save has ended/i.test(document.getElementById('reset-status').textContent)`);
    await shot('offer-5-waits');
    await evaluate(`window.how = ''; window.go()`);
    await wait(`document.getElementById('reset-status').textContent.startsWith('Reset undone')`);
    await saved();
    await shot('offer-6-undone');
    equal(await words(), before, 'the page is just as it was');
    deepEqual(JSON.stringify((await tab.draft()).section.blocks), before);

    // An open form is named, by Reset and by Undo reset.
    await resetPage(evaluate, click);
    await saved();
    await wait(whole(HERE));
    await evaluate(`${EDITOR}.focusBlock(${EDITOR}.section.blocks.find(({ type }) => type === 'paragraph').id)`);
    await click('ui-button[aria-label="Edit paragraph"] [data-slot=button]');
    await wait(`document.querySelector('${FORM}')`);
    await evaluate(`document.querySelector('${FORM}').focus()`);
    await tab.send('Input.insertText', { text: ' In a form.' });
    await click(HERE);
    await wait(QUESTION);
    await shot('offer-7-question-form');
    ok((await evaluate(QUESTION)).includes(', also in an open form or field.'));
    await press('Escape');
    await wait(`!${QUESTION}`);
    equal(await evaluate(`document.activeElement === document.querySelector('${HERE}')`), true, 'and back to it');
  });

  test(`${lookName(look)}: a Reset and an Undo reset without an answer`, OPTIONS, async (t) => {
    const tab = await devLooks(t), { evaluate, wait, still, shot } = tab;
    const click = async (/** @type {string} */ at) => {
      await evaluate(`document.querySelector('${at}').scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
      await still();
      await tab.click(at);
    };
    await tab.open(look, longArticle(1));
    await evaluate(SERVER);
    const stored = async () => (await tab.draft()).section.blocks.length, all = await stored();
    await evaluate(`window.how = 'hold'`);
    await resetPage(evaluate, click);
    await wait(`${SHOWN} === 'Resetting…'`);
    await shot('unclear-0-resetting');
    await evaluate(`window.how = 'lost'; window.go()`);
    await wait(`${SHOWN}.startsWith('It isn’t clear whether the page was reset.')`);
    await shot('unclear-1-reset');
    ok(await stored() < all, 'it was stored');
    ok(await evaluate(whole('#retry-save [data-slot=button]')));
    await evaluate(`window.how = ''`);
    await click('#retry-save [data-slot=button]');
    await wait(`${SHOWN} === 'Saved.'`);
    equal(await stored(), all, 'Retry save keeps the page');
    await resetPage(evaluate, click);
    await wait(whole(HERE));
    await evaluate(`window.how = 'lost'`);
    await click(HERE);
    await wait(`${SHOWN}.startsWith('It isn’t clear whether the reset was undone.')`);
    await shot('unclear-2-undo-reset');
    ok(await evaluate(whole(HERE)), 'the way on stands beside it');
    await evaluate(`window.how = ''`);
    await click(HERE);
    await wait(`document.getElementById('reset-status').textContent.startsWith('Reset undone')`);
    equal(await stored(), all);
  });
}

test('on a phone with 200 % text both answers of each question are in sight, without scrolling', OPTIONS, async (t) => {
  const tab = await devLooks(t), { evaluate, wait, send, shot, still } = tab;
  await tab.open([390, 'compact', 'light', 32], longArticle(1));
  // Load's question stands with the conflict: somebody else's version has refused this save.
  await evaluate(`(() => { const real = fetch; window.fetch = async (to, init) => init?.method === 'PUT'
    ? Response.json({ error: 'changed' }, { status: 409 }) : real(to, init); })()`);
  await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'p1-1', set: { text: 'Mine' } }, 'Edited')`);
  await wait(`${EDITOR}.hasAttribute('draft-unsaved') && !${EDITOR}.readOnly`);
  /** @type {string[]} */ const hidden = [];
  for (const height of [844, 900]) {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height, deviceScaleFactor: 1, mobile: false });
    for (const [i, [value, text]] of QUESTIONS.entries()) {
      const dialog = `document.querySelector('ui-dialog-close[value=${value}]').closest('ui-dialog')`;
      await evaluate(`(() => { const dialog = ${dialog};
        dialog.querySelector('[data-slot=dialog-description]').textContent = ${JSON.stringify(text)};
        dialog.open = true; return true; })()`);
      await wait(`${dialog}.querySelector('ui-dialog-content').hasAttribute('data-open')`);
      await still();
      const at = await evaluate(`(() => { const panel = ${dialog}.querySelector('ui-dialog-content');
        const { bottom } = panel.getBoundingClientRect();
        const ends = [...panel.querySelectorAll('[data-dialog-actions] button')]
          .map((b) => b.getBoundingClientRect().bottom);
        return { needs: panel.scrollHeight, has: panel.clientHeight, scrolled: panel.scrollTop,
          below: Math.round(Math.max(...ends) - Math.min(bottom, innerHeight)) }; })()`);
      console.log(`IN SIGHT ${height} ${value} ${JSON.stringify(at)} ${text}`);
      ok(at.needs > 200, `${value} is drawn`);
      if (height === 844 && [0, 8, 12].includes(i)) await shot(`in-sight-${value}-${i}`);
      await evaluate(`${dialog}.open = false; true`);
      await wait(`!${dialog}.querySelector('ui-dialog-content').hasAttribute('data-open')`);
      if (SCROLLS(text) || (at.below <= 0 && at.scrolled === 0)) continue;
      hidden.push(`${height} px, ${at.below} px below: ${text}`);
    }
  }
  deepEqual(hidden, []);
});
