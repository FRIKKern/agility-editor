// A tall form is open, and the author scrolls on to the end of the page. The page stays where they scrolled it, and so
// does the button they are about to press: the form's height is measured without the page getting shorter meanwhile.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { keepFormOpen } from '../test-support/details.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const EDITOR = query('bp-agility'), LAST = '.inspector ui-button[aria-label="Remove question 3"] [data-slot=button]';
const PAGE = [
  { id: 'title', type: 'heading', level: 1, heading: 'Rent a boat', wide: [1, 5, 3, 21], compact: [1, 1, 3, 9] },
  { id: 'ask', type: 'form', kind: 'questionnaire', title: 'Ask us', intro: 'We answer the same day.', submit: 'Send',
    questions: ['Your name', 'Your email', 'Your question'].map((prompt, i) => ({ id: `ask-${i}`, type: 'text',
      prompt })), wide: [3, 5, 9, 21], compact: [3, 1, 9, 9] },
];
const FRAMES = 'for (let i = 0; i < 6; i++) await new Promise((done) => requestAnimationFrame(done))';
const END = 'document.documentElement.scrollHeight - innerHeight';

for (const width of [1440, 390]) {
  test(`at ${width} px the page stays where it is scrolled to, near its end`, {
    timeout: 90000, skip: !findChrome(),
  }, async (t) => {
    const { view, open, evaluate } = await keepFormOpen(await lookTab(t, PAGE));
    await view(width, 'light', 900);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(`${EDITOR}.focusBlock('ask')`);
    await until(() => evaluate(`!!${query(LAST)}?.checkVisibility()`), Boolean);
    // At the end of the page the form takes the room there is, and so the page has a new end, further down.
    const room = await evaluate(`(async () => {
      const height = () => document.querySelector('.inspector').getBoundingClientRect().height;
      ${FRAMES};
      scrollTo({ top: ${END}, behavior: 'instant' });
      ${FRAMES};
      dispatchEvent(new Event('resize'));
      ${FRAMES};
      return { form: height(), further: ${END} - scrollY };
    })()`);
    t.diagnostic(JSON.stringify(room));
    ok(room.form > 0.38 * 900 + 40, `the form is as tall as it needs: ${room.form} px`);
    ok(room.further >= 40, `the page goes on for ${room.further} px`);
    const seen = await evaluate(`(async () => {
      const button = ${query(LAST)}, at = [];
      scrollTo({ top: ${END}, behavior: 'instant' });
      for (let i = 0; i < 12; i++) {
        at.push([scrollY, button.getBoundingClientRect().top].map(Math.round).join(' '));
        await new Promise((done) => requestAnimationFrame(done));
      }
      return [...new Set(at)];
    })()`);
    t.diagnostic(`the page and the button, from frame to frame: ${seen.join(', ')}`);
    equal(seen.length, 1, `neither moves by itself: ${seen.join(', ')}`);
  });
}
