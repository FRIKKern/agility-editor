// What an author sees and can reach of a form with four questions in the open panel, and what moves the sheet when
// "Move down question 2" is pressed after a move by key. Takes pictures and measures. Not a test of right or wrong.
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { keyboard } from '../../test-support/dev-editor-tab.mjs';
import { keepFormOpen } from '../../test-support/details.mjs';
import { lookTab, query, until } from '../../test-support/look-tab.mjs';

const ASKS = ['Your name', 'Your email', 'How many people?', 'Your question'];
const page = (count) => [
  { id: 'title', type: 'heading', level: 1, heading: 'Rent a boat', wide: [1, 5, 3, 21], compact: [1, 1, 3, 9] },
  { id: 'ask', type: 'form', kind: 'questionnaire', title: 'Ask us', intro: 'We answer the same day.', submit: 'Send',
    questions: ASKS.slice(0, count).map((prompt, i) => ({ id: `ask-${i}`, type: 'text', prompt })),
    wide: [3, 5, 9, 21], compact: [3, 1, 9, 9] },
];
const E = query('bp-agility'), PANEL = '[data-slot=agility-block-inspector]';
const button = (name) => `${PANEL} ui-button[aria-label="${name}"] [data-slot=button]`;
const DOWN = button('Move down question 2');
/** Where the sheet and one button are, how far each is scrolled, and what is drawn at the button's middle. */
const STATE = (selector) => `(() => {
  const s = document.querySelector('.inspector'), el = document.querySelector(${JSON.stringify(selector)});
  const box = (n) => { const r = n.getBoundingClientRect(); return [r.top, r.bottom].map(Math.round); };
  const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { page: Math.round(scrollY), pageMost: document.documentElement.scrollHeight - innerHeight, sheet: box(s),
    inside: Math.round(s.scrollTop), high: s.scrollHeight, max: s.style.maxHeight || getComputedStyle(s).maxHeight,
    foot: document.querySelector('[data-slot=agility-line-actions]').style.bottom, low: s.hasAttribute('data-low'),
    editorEnd: box(document.querySelector('bp-agility'))[1], button: box(el), clear: el.contains(hit),
    under: el.contains(hit) ? '' : hit ? hit.outerHTML.split('>')[0].slice(0, 60) : 'nothing',
    focus: document.activeElement.getAttribute('aria-label') };
})()`;
/** The same, frame by frame, from now. A line only where something changed. */
const TRACE = (selector, frames, first) => `(async () => {
  const lines = []; let was = '';
  const look = (at) => { const now = JSON.stringify(${STATE(selector)}); if (now !== was) lines.push(at + ' ' + now); was = now; };
  look('before'); ${first}; look('at once');
  for (let i = 1; i <= ${frames}; i++) { await new Promise(requestAnimationFrame); look('frame ' + i); }
  return lines;
})()`;

test('form', { timeout: 400000 }, async (t) => {
  await mkdir('lab-out', { recursive: true });
  const look = await keepFormOpen(await lookTab(t, page(4))), { seed, view, open, evaluate, send } = look;
  const { press: key } = keyboard(look);
  const ready = `${E}?.readOnly === false && !${E}.hasAttribute('draft-saving')`;
  const paint = () => evaluate('new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => d(1))))');
  const shot = async (name) => {
    await paint();
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    await writeFile(`lab-out/form-${name}.jpg`, Buffer.from(data, 'base64'));
  };
  const start = async (count, width, height) => {
    await seed(page(count));
    await view(width, 'light', height);
    await open('/', ready, 'light');
    await evaluate(`${E}.focusBlock('ask')`);
    await until(() => evaluate(`!!${query(`${PANEL} input[aria-label="Question 1"]`)}`), Boolean);
    await paint();
  };
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await start(4, width, height);
    await shot(`${width}-top`);
    // By wheel over the form, as an author scrolls it: can each button be brought clear, and pressed there?
    for (const name of ['Move down question 1', 'Move down question 2', 'Remove question 4', 'Add question', 'Apply']) {
      await evaluate(`document.querySelector('.inspector').scrollTop = 0`);
      let clear = false, turns = 0;
      for (; turns < 40 && !clear; turns++) {
        const s = await evaluate(STATE(button(name)));
        clear = s.clear;
        if (!clear) await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: width / 2, y: s.sheet[0] + 60, deltaX: 0, deltaY: 60 });
        await paint();
      }
      t.diagnostic(`${width} wheel to ${name}: ${clear ? `clear after ${turns - 1}` : 'NEVER CLEAR'} ${JSON.stringify(await evaluate(STATE(button(name))))}`);
      if (name === 'Move down question 2') await shot(`${width}-second`);
      if (name === 'Add question') await shot(`${width}-end`);
    }
    // By Tab from the form's first field: is each stop drawn whole?
    await evaluate(`(document.querySelector('.inspector').scrollTop = 0,
      document.querySelector('${PANEL} [data-block-type=form] input').focus())`);
    const stops = [];
    for (let i = 0; i < 40; i++) {
      await paint();
      const s = await evaluate(`(() => { const a = document.activeElement; if (!a.closest('${PANEL}')) return null;
        const r = a.getBoundingClientRect(), at = [r.top + 2, r.bottom - 2].map((y) => a.contains(document.elementFromPoint(r.x + r.width / 2, y)));
        return [a.getAttribute('aria-label') || a.textContent.trim(), at[0] && at[1]]; })()`);
      if (!s) break;
      stops.push(s[1] ? s[0] : `NOT WHOLE: ${s[0]}`);
      await key('Tab');
    }
    t.diagnostic(`${width} Tab: ${stops.join(' | ')}`);
  }
  // The very steps of dev-form-questions, at its height, watched frame by frame.
  for (const width of [1440, 390]) {
    await start(3, width, 1000);
    await evaluate(`document.querySelector(${JSON.stringify(button('Move up question 3'))}).scrollIntoView({ block: 'center' })`);
    await paint();
    await look.click(button('Move up question 3'));
    await wait(1500);
    await key('Enter');
    const lines = await evaluate(TRACE(DOWN, 40, `document.querySelector(${JSON.stringify(DOWN)}).scrollIntoView({ block: 'center' })`));
    for (const line of lines) t.diagnostic(`${width} ${line}`);
    await shot(`${width}-pressed`);
  }
});
