// A press in the row at the top of Agility's own page never takes a button from under the next one, in headless Chrome
// at 390, 768, 1000, 1280 and 1440 px. A save is refused, with few words or many, tried again in vain, and then kept:
// from the first frame to the last every button in the row stands where it stood, by mouse and by Enter. And whoever
// goes on pressing where Check page was never asks to publish.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { devLooks, EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { NO_TRIES } from '../test-support/own-tries.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPTIONS = { skip: !findChrome(), timeout: 180000 };
/** @type {typeof import('../test-support/dev-looks.mjs').LOOKS} */
const WIDTHS = [[390, 'compact', 'light', 16], [768, 'wide', 'light', 16], [1000, 'wide', 'light', 16],
  [1280, 'wide', 'light', 16], [1440, 'wide', 'light', 16]];
const REASONS = { short: 'The disk is full.', long: 'The disk that this page is kept on is full, and so is the one '
  + 'beside it. Ask whoever looks after the server to make some room there, and then try once more.' };
const RETRY = '#retry-save [data-slot=button]';
const PUBLISH = '.top ui-button[aria-label="Publish request"] [data-slot=button]';
/** Every frame: what the row says, and where each of its other buttons is. `seen` has each new one. */
const WATCH = `(() => { window.seen = [];
  const look = () => {
    const at = [...document.querySelectorAll('.top :is(h1, button, [role=radio], [data-slot=button])')]
      .filter((node) => node.checkVisibility() && !node.closest('ui-popover-content, [data-slot=agility-said]'))
      .map((node) => { const { left, top, right, bottom } = node.getBoundingClientRect();
        return [node.textContent.trim() || node.closest('[aria-label]')?.ariaLabel,
          ...[left, top, right, bottom].map((n) => Math.round(n * 10) / 10)].join(' '); });
    const said = document.querySelector('[data-slot=agility-said-line]').innerText.trim().replace(/\\s+/g, ' ');
    const last = seen.at(-1);
    if (last?.said !== said || last.at.join() !== at.join()) seen.push({ said, at, y: scrollY });
    requestAnimationFrame(look);
  };
  look(); })()`;
const SERVER = `(() => { const real = fetch; window.fetch = async (to, init) => {
  if (init?.method !== 'PUT') return real(to, init);
  await new Promise((done) => setTimeout(done, 300));
  return window.why ? Response.json({ error: window.why }, { status: window.how ?? 500 }) : real(to, init); }; })()`;

for (const look of WIDTHS) for (const [size, why] of Object.entries(REASONS)) for (const by of ['mouse', 'Enter']) {
  test(`at ${lookName(look)} Retry save by ${by} moves no button, with a ${size} reason`, OPTIONS, async (t) => {
    const page = await devLooks(t, undefined, true), { evaluate, wait, click } = page, { press: key } = keyboard(page);
    await page.open(look, longArticle(3));
    await evaluate(SERVER);
    await evaluate(NO_TRIES);
    await page.still();
    await evaluate(WATCH);
    await pause(300);
    const press = async () => {
      if (by === 'mouse') return click(RETRY);
      await evaluate(`document.querySelector('${RETRY}').focus()`);
      await key('Enter');
    };
    const refused = `!document.querySelector('#retry-save').hidden && !${EDITOR}.readOnly
      && !document.querySelector('#draft-error').hasAttribute('data-saving')`;
    await evaluate(`window.why = ${JSON.stringify(why)};
      ${EDITOR}.apply({ op: 'patch-block', id: 'p1-1', set: { text: 'New.' } })`);
    await wait(refused);
    await pause(300);
    await press();
    await wait(`/^Saving/.test(document.querySelector('#draft-error').textContent)`);
    await wait(refused);
    await pause(300);
    await evaluate(`window.why = ''`);
    await press();
    await wait(`/^Saved\\./.test(document.querySelector('#draft-error').textContent)`);
    await pause(1200);
    /** @type {{ said: string, at: string[], y: number }[]} */ const seen = await evaluate('seen');
    const said = seen.map((one) => one.said).join(' | '), [first] = seen;
    t.diagnostic(said);
    ok(first.at.length >= 6, `${first.at}`);
    for (const words of [why, 'Saving…', 'Saved.']) ok(said.includes(words), `“${words}” in ${said}`);
    for (const one of seen) deepEqual(one.at, first.at, `with “${one.said}”, scrolled ${first.y} to ${one.y}`);
    if (look[0] >= 600) equal(await evaluate(`document.querySelector('.top [data-slot=toolbar]').nextElementSibling
      .dataset.slot`), 'agility-said', 'Tab comes to it where it is drawn');
  });
}

const PASS = `(() => { const real = fetch; window.asked = 0;
  ${EDITOR}.addEventListener('bp-agility:publish-request', () => { asked += 1; });
  window.fetch = async (to, init) => String(to) !== '/api/proof'
    ? real(to, init) : Response.json({ bundle: { rev: ${EDITOR}.rev, laws: [], status: 'pass',
      diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) } }); })()`;
for (const look of WIDTHS.slice(0, 2)) for (const by of ['mouse', 'Enter']) {
  test(`at ${lookName(look)} seven presses by ${by} from Check page on never ask to publish`, OPTIONS, async (t) => {
    const page = await devLooks(t, undefined, true), { evaluate, send } = page, { press: key } = keyboard(page);
    await page.open(look, longArticle(3));
    await evaluate(PASS);
    const steps = `[...document.querySelectorAll('#check button, ${PUBLISH}')]
      .filter((node) => node.checkVisibility())`;
    // Where Check page was. On a phone that is a row higher once the result has scrolled the page.
    const x = await evaluate(`(() => { const { left, width } = ${steps}[0].getBoundingClientRect();
      return left + width / 2; })()`);
    if (by === 'Enter') await evaluate(`document.querySelector('#check button').focus()`);
    const press = async () => {
      if (by === 'Enter') return key('Enter');
      const y = await evaluate(`(() => { const { top, height } = ${steps}[0].getBoundingClientRect();
        return top + height / 2; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
    };
    const labels = [];
    for (let i = 0; i < 7; i++) {
      await press();
      await pause(700);
      labels.push(await evaluate(`${steps}.map((node) => node.textContent.trim()).join()`));
    }
    t.diagnostic(labels.join(' | '));
    ok(labels.includes('Show result') && labels.at(-1) === 'Publish request', labels.join());
    equal(await evaluate('asked'), 0);
    if (by === 'Enter') return; // Show result takes the focus to the result
    await pause(1100);
    await press();
    equal(await evaluate('asked'), 1, 'once the author has waited, a press there is meant');
  });
}
