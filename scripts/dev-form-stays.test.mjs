// The panel's form is open and scrolled, and the author edits: every button stands where it did in the form, from
// frame to frame, as the form takes more room. It is made to happen, not waited for: the form is scrolled first, then
// the page a little, which gives it room, and then the edit lets it take that room.
import { deepEqual, equal, ok } from 'node:assert/strict';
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
/** Waits for frames, in the page. */
const FRAMES = 'for (let i = 0; i < 6; i++) await new Promise((done) => requestAnimationFrame(done));';
/** Where each of `names` stands from the form's top, in every frame while `act` is done. @param {string[]} names
 * @param {string} act */
const watch = (names, act) => `(async () => {
  const at = [], top = (one) => document.querySelector(one).getBoundingClientRect().top;
  const look = () => at.push(${JSON.stringify(names.map(named))}.map((one) => Math.round(top(one)
    - top('.inspector'))).join(' '));
  look();
  ${act};
  for (let i = 0; i < 14; i++) { await new Promise((done) => requestAnimationFrame(done)); look(); }
  return [...new Set(at)];
})()`;

for (const width of [1440, 390]) {
  test(`at ${width} px nothing in the form moves as the author edits in it`, {
    timeout: 120000, skip: !findChrome(),
  }, async (t) => {
    const { view, open, evaluate, send } = await keepFormOpen(await lookTab(t, PAGE));
    const ready = `${EDITOR}?.readOnly === false && !${EDITOR}.hasAttribute('draft-saving')`;
    const fresh = async () => {
      await view(width, 'light', 900);
      await open('/', ready, 'light');
      await evaluate(`${EDITOR}.focusBlock('ask')`);
      await until(() => evaluate(`!!${query(named('Remove question 5'))}?.checkVisibility()`), Boolean);
      await evaluate(`(async () => { ${FRAMES} })()`);
    };
    /** Turns the wheel over the form, or over the page. */
    const wheel = async (/** @type {boolean} */ form, /** @type {number} */ deltaY) => {
      const { x, y } = await evaluate(`(() => { const r = ${SHEET}.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: ${form} ? r.top + 20 : Math.min(r.top / 2 + 60, 300) }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
      await evaluate(`(async () => { ${FRAMES} ${FRAMES} })()`);
    };
    const form = () => evaluate(`(() => { const s = ${SHEET}; return { top: Math.round(s.scrollTop),
      high: Math.round(s.getBoundingClientRect().height), all: s.scrollHeight,
      canvas: Math.round(${EDITOR}.getBoundingClientRect().bottom) }; })()`);

    await fresh();
    await evaluate(`${query('.inspector input[aria-label="Question 1"]')}.focus()`);
    await wheel(true, 60);
    const scrolled = await form();
    ok(scrolled.top > 0, `the author scrolled the form: ${JSON.stringify(scrolled)}`);
    // Until there is more room under the canvas than the form is high.
    await wheel(false, scrolled.canvas - 350);
    const before = await form();
    ok(900 - before.canvas > before.high + 60, `there is room for more of it: ${JSON.stringify(before)}`);
    deepEqual([before.top, before.high], [scrolled.top, scrolled.high], 'the page went on, and the form did not');
    // A shorter title makes the canvas lower, and so the form is measured again. Nothing in the form changes.
    const grew = await evaluate(watch(['Move down question 1', 'Remove question 2'],
      `${EDITOR}.apply({ op: 'patch-block', id: 'title', set: { heading: 'Rent a boat' } })`));
    const after = await form();
    t.diagnostic(JSON.stringify({ scrolled, before, grew, after }));
    ok(after.high > before.high + 20, `it took the room there was: ${before.high} to ${after.high} px`);
    equal(after.top, scrolled.top, 'it is scrolled as far as the author left it');
    equal(grew.length, 1, `and in no frame did a button move in it: ${grew.join(', ')}`);
  });
}
