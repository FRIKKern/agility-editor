// The first steps of dev-form-questions, again and again, with every frame written down: what moves the form after a
// button has been scrolled to? A round is printed when a press fails, or when the form moved with nobody scrolling it.
import { test } from 'node:test';
import { pressInView } from '../../test-support/chrome-env.mjs';
import { keyboard } from '../../test-support/dev-editor-tab.mjs';
import { keepFormOpen } from '../../test-support/details.mjs';
import { lookTab, query, until } from '../../test-support/look-tab.mjs';

const PAGE = [
  { id: 'title', type: 'heading', level: 1, heading: 'Rent a boat', wide: [1, 5, 3, 21], compact: [1, 1, 3, 9] },
  { id: 'ask', type: 'form', kind: 'questionnaire', title: 'Ask us', intro: 'We answer the same day.', submit: 'Send',
    questions: [{ id: 'ask-response', type: 'text', prompt: 'Your question' }], wide: [3, 5, 9, 21], compact: [3, 1, 9, 9] },
];
const E = query('bp-agility'), PANEL = '[data-slot=agility-block-inspector]';
const button = (name) => `${PANEL} ui-button[aria-label="${name}"] [data-slot=button]`;
const RECORD = `(() => {
  const log = window.frames_ = []; let was = '', n = 0;
  const box = (node) => { const r = node.getBoundingClientRect(); return [r.top, r.bottom].map(Math.round); };
  const look = () => {
    const s = document.querySelector('.inspector'), rows = [...s.querySelectorAll('ui-button[aria-label^="Move down question"]')];
    const now = JSON.stringify({ page: Math.round(scrollY), sheet: box(s), inside: Math.round(s.scrollTop), high: s.scrollHeight, max: s.style.maxHeight,
      foot: document.querySelector('[data-slot=agility-line-actions]').style.bottom, editorEnd: box(document.querySelector('bp-agility'))[1],
      downs: rows.map((r) => box(r.firstElementChild)[0]), focus: document.activeElement.getAttribute('aria-label'), saving: document.querySelector('bp-agility').getAttribute('draft-saving') });
    if (now !== was) log.push(n + ' ' + now); was = now; n++; requestAnimationFrame(look);
  };
  for (const name of ['scrollIntoView', 'focus']) { const real = Element.prototype[name] ?? HTMLElement.prototype[name];
    (name === 'focus' ? HTMLElement : Element).prototype[name] = function (...a) { log.push(n + ' -- ' + name + ' ' + (this.getAttribute('aria-label') ?? this.dataset.slot)); return real.apply(this, a); }; }
  addEventListener('pointerdown', ({ target, clientY }) => log.push(n + ' -- press on ' + (target.closest('[aria-label]')?.getAttribute('aria-label')) + ' at ' + Math.round(clientY)), true);
  addEventListener('keydown', ({ key }) => log.push(n + ' -- key ' + key), true);
  look();
})()`;

test('again', { timeout: 800000 }, async (t) => {
  const look = await keepFormOpen(await lookTab(t, PAGE)), { seed, view, open, evaluate, send } = look, { press: key } = keyboard(look);
  const ready = `${E}?.readOnly === false && !${E}.hasAttribute('draft-saving')`;
  const press = (name) => pressInView(look, button(name));
  const write = (text) => send('Input.insertText', { text });
  let bad = 0, moved = 0, slid = 0;
  for (let round = 1; round <= 24; round++) {
    const width = round % 2 ? 1440 : 390;
    await seed(PAGE);
    await view(width, 'light', 1000);
    await open('/', ready, 'light');
    await evaluate(`${E}.focusBlock('ask')`);
    await until(() => evaluate(`!!${query(`${PANEL} input[aria-label="Question 1"]`)}`), Boolean);
    await evaluate(RECORD);
    let failed = '';
    try {
      await press('Add question'); await write('Your name'); await key('Enter'); await write('Your email'); await key('Tab');
      await write('you@example.org');
      await press('Move up question 3');
      await until(() => evaluate(ready), Boolean);
      await key('Enter');
      await press('Move down question 2');
    } catch (error) { failed = String(error.message).slice(0, 300); }
    const log = await evaluate('window.frames_');
    // A button that stands somewhere else, though neither scroll, focus nor key came just before.
    const jumps = log.filter((line, i) => i && !line.includes(' -- ') && !log[i - 1].includes(' -- ')
      && JSON.stringify(JSON.parse(line.slice(line.indexOf('{'))).downs) !== JSON.stringify(JSON.parse(log[i - 1].slice(log[i - 1].indexOf('{'))).downs));
    // The page's own place: right after a scroll it may only stand still, unless a key or a press came between.
    const at = (line) => JSON.parse(line.slice(line.indexOf('{'))).page;
    let last = null, by = '';
    for (const line of log) {
      if (line.includes(' -- ')) { by = line.slice(line.indexOf(' -- ') + 4); continue; }
      if (last !== null && at(line) !== last && !by) { slid++; t.diagnostic(`  PAGE JUMPED from ${last}: ${line}`); }
      last = at(line); by = '';
    }
    if (failed) bad++;
    if (jumps.length) moved++;
    t.diagnostic(`round ${round} at ${width}: ${failed || 'pressed'}; moved by itself in ${jumps.length} frames`);
    if (failed || round <= 2 || (jumps.length && moved <= 4)) for (const line of log) t.diagnostic(`  ${line}`);
  }
  t.diagnostic(`${bad} of 24 failed, ${moved} moved by themselves, the page jumped ${slid} times`);
});
