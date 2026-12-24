// In Chrome with a mouse: quick clicks from text to text while an app thinks (`accept`), a letter in each, and then a
// field outside the page. Each letter is stored where it was typed, and what is typed next goes in the field.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const BLOCKS = [['title', 'At the harbour'], ['p1', 'The boats come in.'], ['p2', 'The nets are hung up.']]
  .map(([id, words], i) => ({ id, ...(i ? { type: 'paragraph', text: words }
    : { type: 'heading', level: 1, heading: words }), wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const EDITOR = query('bp-agility');
const STATE = `(() => ({ page: ${EDITOR}.section.blocks.map((at) => at.heading ?? at.text),
  open: document.querySelectorAll('[data-slot=agility-text]').length, field: document.querySelector('#outside').value,
  focus: document.activeElement.id, taken: window.taken,
  said: [...document.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent).join(' ') }))()`;
const FRAMES = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';

test('quick clicks, then a field outside: every letter is stored, and the field keeps the focus', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { view, open, evaluate, send, seed } = await lookTab(t, BLOCKS, undefined, { mouse: true });
  const letter = (/** @type {string} */ c) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c });
  for (const width of [390, 1440]) await t.test(`${width} px`, async () => {
    await seed(BLOCKS);
    await view(width, 'light', 844);
    await open('/', `${EDITOR}?.readOnly === false`, 'light');
    await evaluate(`(() => { window.answers = []; let rev = 100; ${EDITOR}.accept = () => new Promise((yes) =>
      window.answers.push(() => yes({ rev: String(++rev) })));
      const field = document.createElement('input'); field.id = 'outside'; document.body.prepend(field); })()`);
    await evaluate(FRAMES);
    for (const [id, c] of [['p1', 'A'], ['p2', 'B'], ['p1', 'C'], ['p1', 'D']]) {
      // Just inside the first letter, in the words or in the open text.
      const at = await evaluate(`(() => { const block = ${EDITOR}.querySelector('[data-block-id="${id}"]');
        const box = block.querySelector('textarea') ?? block.querySelector('p'), r = box.getBoundingClientRect();
        return { x: r.left + 1 + parseFloat(getComputedStyle(box).paddingLeft), y: r.top + r.height / 2 }; })()`);
      const press = { ...at, button: 'left', clickCount: 1 };
      await Promise.all([send('Input.dispatchMouseEvent', { type: 'mousePressed', ...press }),
        send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...press }), letter(c)]);
    }
    ok(await evaluate('window.answers.length'), 'the app hasn’t answered');
    await evaluate(`(() => { document.querySelector('#outside').focus(); window.taken = 0;
      ${EDITOR}.addEventListener('focusin', () => { window.taken++; }); })()`);
    for (const c of 'mail') {
      await letter(c);
      await evaluate('window.answers.shift()?.(); true');
      await evaluate(`new Promise((done) => setTimeout(done, 80)).then(() => ${FRAMES})`);
    }
    await until(async () => { await evaluate('window.answers.shift()?.(); true');
      return evaluate(`new Promise((done) => setTimeout(() => done(window.answers.length), 80))`); }, (n) => n === 0);
    const { said, ...now } = await evaluate(STATE);
    deepEqual(now, { page: ['At the harbour', 'CDAThe boats come in.', 'BThe nets are hung up.'], open: 0,
      field: 'mail', focus: 'outside', taken: 0 }, said);
  });
});
