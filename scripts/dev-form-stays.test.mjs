// The panel's form is open and scrolled, and the author edits: every button in it stays where it is in the window, from
// frame to frame, as the form takes more room. It is made to happen, not waited for: the form is scrolled first, then
// the page a little, which gives it room, and then the edit lets it take that room.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keepFormOpen } from '../test-support/details.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const EDITOR = query('bp-agility'), SHEET = query('.inspector');
const named = (/** @type {string} */ name) => `.inspector ui-button[aria-label="${name}"] [data-slot=button]`;
const PAGE = [
  { id: 'title', type: 'heading', level: 1, heading: 'Rent a boat', wide: [1, 5, 3, 21], compact: [1, 1, 3, 9] },
  { id: 'ask', type: 'form', kind: 'questionnaire', title: 'Ask us', intro: 'We answer the same day.', submit: 'Send',
    questions: ['Your name', 'Your email', 'Your boat', 'The day', 'Your question'].map((prompt, i) => ({
      id: `ask-${i}`, type: 'text', prompt })), wide: [3, 5, 9, 21], compact: [3, 1, 9, 9] },
];
/** Waits for frames, in the page. */
const FRAMES = 'for (let i = 0; i < 6; i++) await new Promise((done) => requestAnimationFrame(done));';
/** Where each of `names` stands in the window, in every frame while `act` is done, and what the form is after it.
 * @param {string[]} names @param {string} act */
const watch = (names, act) => `(async () => {
  const at = [], sheet = ${SHEET};
  const look = () => at.push(${JSON.stringify(names.map(named))}.map((one) =>
    Math.round(document.querySelector(one)?.getBoundingClientRect().top)).join(' '));
  look();
  ${act};
  for (let i = 0; i < 14; i++) { await new Promise((done) => requestAnimationFrame(done)); look(); }
  return { at: [...new Set(at)], top: Math.round(sheet.scrollTop), page: Math.round(scrollY),
    high: Math.round(sheet.getBoundingClientRect().height) };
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
      high: Math.round(s.getBoundingClientRect().height), all: s.scrollHeight, client: s.clientHeight,
      foot: Math.round(${query('[data-slot=agility-line-actions]')}.getBoundingClientRect().bottom) }; })()`);
    const press = (/** @type {string} */ name) => `document.querySelector('${named(name)}').click()`;

    // The form takes more room. At the page's end it is as tall as the room; the page then has a new end, further down.
    await fresh();
    await wheel(false, 4000);
    await evaluate(`(async () => { dispatchEvent(new Event('resize')); ${FRAMES} })()`);
    const low = await form();
    ok(low.high > 0.38 * 900 + 40, `the form is as tall as the room: ${low.high} px`);
    await evaluate(`${query('.inspector input[aria-label="Question 1"]')}.focus()`);
    await wheel(true, 60);
    const scrolled = await form();
    ok(scrolled.top > 0, `the author scrolled the form: ${scrolled.top} px`);
    await wheel(false, 120);
    const before = await form();
    equal(before.top, scrolled.top, 'the page went on, and the form did not');
    // One question more or less changes the height of the canvas and of the form.
    const grew = await evaluate(watch(['Move down question 1', 'Remove question 2'], press('Remove question 5')));
    t.diagnostic(`more room: ${JSON.stringify({ low, scrolled, before, grew })}`);
    equal(grew.at.length, 1, `every button stands still: ${grew.at.join(', ')}`);
    equal(grew.top, scrolled.top);
  });
}
