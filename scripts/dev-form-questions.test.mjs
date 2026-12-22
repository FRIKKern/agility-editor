// An author makes a form for a landing page: a name, an email address and a question, moved and removed, with the
// mouse and the keyboard. The page, /live, Email and Terminal show all of them, and each Apply is one Undo.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pressInView } from '../test-support/chrome-env.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const EDITOR = query('bp-agility');
const FORM = 'bp-agility [data-block-id=ask]';
const PANEL = '[data-slot=agility-block-inspector]';
const BUTTON = (/** @type {string} */ name) => `${PANEL} ui-button[aria-label="${name}"] [data-slot=button]`;
const BOX = (/** @type {string} */ name) => `${PANEL} input[aria-label="${name}"]`;
const PAGE = [
  { id: 'title', type: 'heading', level: 1, heading: 'Rent a boat', wide: [1, 5, 3, 21], compact: [1, 1, 3, 9] },
  { id: 'ask', type: 'form', kind: 'questionnaire', title: 'Ask us', intro: 'We answer the same day.', submit: 'Send',
    questions: [{ id: 'ask-response', type: 'text', prompt: 'Your question' }], wide: [3, 5, 9, 21],
    compact: [3, 1, 9, 9] },
];

test('an author adds, moves and removes the questions of a form', { timeout: 240000, skip: !findChrome() },
  async (t) => {
    const look = await lookTab(t, PAGE);
    const { seed, view, open, evaluate, send, choose } = look, { press: key } = keyboard(look);
    const ready = `${EDITOR}?.readOnly === false && !${EDITOR}.hasAttribute('draft-saving')`;
    const settled = () => until(() => evaluate(ready), Boolean);
    const asked = () => evaluate(`${EDITOR}.section.blocks.find(({ id }) => id === 'ask').questions
      .map(({ prompt }) => prompt)`);
    const at = () => evaluate("document.activeElement?.getAttribute('aria-label')");
    const press = (/** @type {string} */ name) => pressInView(look, BUTTON(name));
    const write = async (/** @type {string} */ text) => { await send('Input.insertText', { text }); };
    const undo = async () => {
      await pressInView(look, 'ui-button[aria-label=Undo] [data-slot=button]');
      await settled();
    };
    for (const width of [1440, 390]) {
      const shot = async (/** @type {string} */ name, part = '') => {
        if (!EVIDENCE) return;
        await mkdir(EVIDENCE, { recursive: true });
        if (part) await evaluate(`${query(part)}.scrollIntoView({ block: 'center' })`);
        await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(EVIDENCE, `form-${width}-${name}.png`), Buffer.from(data, 'base64'));
      };
      await seed(PAGE);
      await view(width, 'light', 1000);
      // The page before says the same of being ready, so it is left first.
      equal((await send('Page.navigate', { url: 'about:blank' })).errorText, undefined);
      await until(() => evaluate('location.href'), (href) => href === 'about:blank');
      await open('/', ready, 'light');
      await evaluate(`${EDITOR}.focusBlock('ask')`);
      await until(() => evaluate(`!!${query(BOX('Question 1'))}`), Boolean);
      equal(await evaluate(`${query(BUTTON('Remove question 1'))}.hasAttribute('data-disabled')`), true,
        'the last one stays');
      ok(await evaluate(`document.getElementById(${query(BUTTON('Remove question 1'))}
        .getAttribute('aria-describedby')).checkVisibility()`), 'and says why beside it');
      await shot('1-one', BUTTON('Add question'));

      // The mouse for the first, then Enter for the next, as in a list.
      await press('Add question');
      equal(await at(), 'Blank question 1');
      await write('Your name');
      await key('Enter');
      equal(await at(), 'Blank question 1', 'Enter applies it and opens the next');
      await write('Your email');
      await key('Tab');
      equal(await at(), 'Question 3 example', 'Tab goes on to its example, and the box is kept');
      await write('you@example.org');
      await press('Move up question 3');
      await settled();
      deepEqual(await asked(), ['Your question', 'Your email', 'Your name']);
      equal(await at(), 'Move up question 2');
      // Moves are the panel's own until Apply.
      await key('Enter');
      await press('Move down question 2');
      deepEqual(await asked(), ['Your question', 'Your email', 'Your name']);
      await press('Apply');
      await settled();
      deepEqual(await asked(), ['Your email', 'Your name', 'Your question']);
      await shot('2-three', BUTTON('Add question'));
      equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${width}: no sideways scroll`);
      await shot('3-page', FORM);

      const words = ['Ask us', 'Your email', 'you@example.org', 'Your name', 'Your question'];
      const inOrder = (/** @type {string} */ text) => words.every((word, i) => text?.includes(word)
        && (!i || text.indexOf(word) > text.indexOf(words[i - 1])));
      ok(inOrder(await evaluate(`${query(FORM)}.innerText`)), 'the page');
      ok(inOrder(await evaluate(`fetch('/live').then((r) => r.text()).then((html) => new DOMParser()
        .parseFromString(html, 'text/html').querySelector('[data-block=ask]').textContent)`)), '/live');
      await choose('email');
      await until(() => evaluate(`${mailBodyIn()}.textContent`), inOrder);
      await shot('4-email', '#mail-preview');
      await choose('tui');
      await until(() => evaluate(`${query('#tui-preview pre')}.innerText`), inOrder);
      await shot('5-terminal', '#tui-preview');
      await choose('web');

      await evaluate(`${EDITOR}.focusBlock('ask')`);
      await press('Remove question 1');
      equal(await at(), 'Question 1', 'focus is on the one that took its place');
      equal((await asked()).length, 3, 'the page waits');
      await press('Apply');
      await settled();
      deepEqual(await asked(), ['Your name', 'Your question']);
      // One Undo for each Apply.
      for (const want of [['Your email', 'Your name', 'Your question'], ['Your question', 'Your email', 'Your name'],
        ['Your question', 'Your name', 'Your email']]) {
        await undo();
        deepEqual(await asked(), want);
      }
    }
  });
