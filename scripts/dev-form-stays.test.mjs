// The panel's form is open and scrolled, and the author edits: the form takes the room there is under the canvas and
// is still scrolled as far as they left it. It is made to happen, not waited for: the form is scrolled until a little
// is left below, the page until there is room for more than that, and then the edit lets the form take it. On screens
// with one, two and three device pixels to a CSS pixel, and with content that is no whole number of pixels high.
import { ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keepFormOpen } from '../test-support/details.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const EDITOR = query('bp-agility'), SHEET = query('.inspector');
const named = (/** @type {string} */ name) => `.inspector ui-button[aria-label="${name}"] [data-slot=button]`;
const PAGE = [
  { id: 'title', type: 'heading', level: 1, heading: 'Rent a boat for the day. '.repeat(4),
    wide: [1, 5, 3, 21], compact: [1, 1, 3, 9] },
  { id: 'ask', type: 'form', kind: 'questionnaire', title: 'Ask us', intro: 'We answer the same day.', submit: 'Send',
    questions: ['Your name', 'Your email', 'Your boat', 'The day', 'Your question'].map((prompt, i) => ({
      id: `ask-${i}`, type: 'text', prompt })), wide: [3, 5, 9, 21], compact: [3, 1, 9, 9] },
];
/** Until neither the page nor the form has moved for ten frames. */
const STILL = `(async () => {
  for (let same = 0, was = '', n = 0; same < 10 && n < 200; n++) {
    await new Promise((done) => requestAnimationFrame(done));
    const now = [scrollY, ${SHEET}.scrollTop].join();
    [same, was] = [now === was ? same + 1 : 0, now];
  }
})()`;
/** How far the form is scrolled in every frame after a step, and where a button then stands in it, not rounded. A
 * shorter title makes the canvas lower, and so the form is measured again. Nothing in the form changes. */
const EDIT = `(async () => {
  const sheet = ${SHEET}, button = ${query(named('Remove question 5'))}, tops = [], at = [];
  const look = () => {
    tops.push(sheet.scrollTop);
    at.push(button.getBoundingClientRect().top - sheet.getBoundingClientRect().top);
  };
  look();
  ${EDITOR}.apply({ op: 'patch-block', id: 'title', set: { heading: 'Rent a boat' } });
  for (let i = 0; i < 40; i++) { await new Promise((done) => requestAnimationFrame(done)); look(); }
  const far = (all) => Math.max(...all) - Math.min(...all);
  return { crept: far(tops), button: far(at), first: tops[0], last: tops.at(-1), moves: new Set(tops).size };
})()`;

// On a phone the form is far longer than the window, so its own content never stops it there.
for (const width of [1440]) {
  test(`at ${width} px the form stays where the author has scrolled it, on a sharp screen too`, {
    timeout: 240000, skip: !findChrome(),
  }, async (t) => {
    const { seed, open, evaluate, send } = await keepFormOpen(await lookTab(t, PAGE));
    const ready = `${EDITOR}?.readOnly === false && !${EDITOR}.hasAttribute('draft-saving')`;
    const form = () => evaluate(`(() => { const s = ${SHEET}; return { top: s.scrollTop, all: s.scrollHeight,
      high: s.getBoundingClientRect().height, canvas: ${EDITOR}.getBoundingClientRect().bottom }; })()`);
    /** Turns the wheel over the form, or over the page. */
    const wheel = async (/** @type {boolean} */ over, /** @type {number} */ deltaY) => {
      const { x, y } = await evaluate(`(() => { const r = ${SHEET}.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: ${over} ? r.top + 20 : Math.min(r.top / 2 + 60, 300) }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
      await evaluate(STILL);
    };
    const all = [];
    for (const sharp of [1, 2, 3]) for (const part of [0, 0.25, 0.5, 0.75]) {
      await seed(PAGE);
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: sharp, mobile: false });
      await open('/', ready, 'light');
      await evaluate(`${EDITOR}.focusBlock('ask')`);
      await until(() => evaluate(`!!${query(named('Remove question 5'))}?.checkVisibility()`), Boolean);
      await evaluate(`${query('.inspector [data-block-type=form]')}.style.paddingBlockStart = '${part}px'`);
      await evaluate(`${query('.inspector input[aria-label="Question 1"]')}.focus({ preventScroll: true })`);
      await evaluate(STILL);
      const start = await form(), left = Math.min(start.all - 60, 440);
      await wheel(true, start.all - left);
      await wheel(false, (await form()).canvas - (900 - left - 60));
      const before = await form(), edit = await evaluate(EDIT), after = await form();
      const one = { sharp, part, left, before, edit, after };
      t.diagnostic(JSON.stringify(one));
      all.push(one);
    }
    for (const { sharp, part, left, before, edit, after } of all) {
      const which = `${sharp} device pixels, ${part} px more`;
      // That the case is the one it should be: scrolled, with room for more than is left, and then grown.
      ok(before.top > 30, `${which}: the form is scrolled, ${before.top} px`);
      ok(900 - before.canvas > left + 30, `${which}: there is room, ${900 - before.canvas} px for ${left}`);
      ok(after.high > before.high + 20 && after.high < 900 - after.canvas - 10, `${which}: from ${before.high} to ${
        after.high} px, as high as what is left in it`);
      ok(edit.crept < 0.34 && edit.button < 0.34, `${which}: it moved ${edit.crept} px in ${edit.moves} steps`);
    }
  });
}
