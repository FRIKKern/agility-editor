// Publish request that waits, in the browser: with the mouse and the keyboard, a press says why in the page's line of
// messages and moves focus to the one next thing, at 1440 and 1024 px, with normal text and, at 2048, text twice as
// large. Nothing in the header moves, the page doesn't scroll sideways, and nothing is published. (A phone shows the
// next step alone, so Publish request isn't there until it can be pressed: dev-publish-pair.test.mjs.)
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { NO_TRIES } from '../test-support/own-tries.mjs';
import { findChrome } from './lib/chrome.mjs';
import { is } from './lib/keyboard-journey.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const EDITOR = query('bp-agility');
const CHECK = '#check [data-slot=button]';
const PUBLISH = '[data-slot=agility-publish] [data-slot=button]';
const SHOW = '#proof-issues [data-slot=button]';
const RETRY = '#retry-save [data-slot=button]';
const WHY = '[data-slot=agility-publish-why]';
const PAGE = [
  { id: 'main', type: 'heading', heading: 'Trail guide', level: 1, wide: [1, 1, 3, 12], compact: [1, 1, 3, 9] },
  { id: 'notes', type: 'heading', heading: 'Trail notes', level: 3, wide: [3, 1, 5, 12], compact: [3, 1, 5, 9] },
  { id: 'body', type: 'paragraph', text: 'Start at the gate and keep left at the fork.', wide: [5, 1, 7, 12],
    compact: [5, 1, 8, 9] },
];
/** So long that the wheel is over the page: under a short one the panel begins, and a wheel there moves only that. */
const LONG = [...PAGE, ...Array.from({ length: 12 }, (_, i) => ({ id: `more${i}`, type: 'paragraph',
  text: `Stop ${i + 1} is by the water.`, wide: [7 + 2 * i, 1, 9 + 2 * i, 12],
  compact: [8 + 3 * i, 1, 11 + 3 * i, 9] }))];
/** The heading that skips a level blocks the page. */
function prove(/** @type {string} */ _origin, /** @type {any} */ { rev }) {
  return { bundle: { rev, status: 'fail', laws: [{ id: 'skipped-heading-level', status: 'fail', measured: 1 }],
    diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) },
  findings: [{ law: 'skipped-heading-level', blockId: 'notes', level: 3, previous: 1 }] };
}
const PLACES = `['.top', '#check [data-slot=button]', '[data-slot=agility-publish] [data-slot=button]',
  'ui-button[aria-label=Undo] [data-slot=button]', '[data-slot=agility-canvas]'].map((part) => {
  const { left, top, width } = document.querySelector(part).getBoundingClientRect();
  return [left, top + scrollY, width].map(Math.round);
})`;
const SAID = `(() => { const node = ${query(WHY)}, bar = ${query('.top')};
  return { text: node.textContent, seen: node.checkVisibility() && node.getBoundingClientRect().height > 0,
    inside: node.getBoundingClientRect().right <= innerWidth && bar.contains(node),
    page: document.documentElement.scrollWidth <= innerWidth }; })()`;

test('a waiting Publish request says why and leads to what comes first', { timeout: 240000, skip: !findChrome() },
  async (t) => {
    const look = await lookTab(t, PAGE, undefined, { prove });
    const { view, open, evaluate, send, click } = look, { press } = keyboard(look);
    const paint = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    for (const [width, large, theme] of /** @type {[number, boolean, string][]} */ ([[1440, false, 'light'],
      // Under 62.5 rem it isn't there before the check has passed (dev-top-row.test.mjs).
      [2048, true, 'light'], [1024, false, 'light'], [1024, false, 'dark']])) {
      const at = `${width}-${large ? 200 : 100}-${theme}`;
      const shot = async (/** @type {string} */ name) => {
        await paint();
        if (!EVIDENCE) return;
        await mkdir(EVIDENCE, { recursive: true });
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(EVIDENCE, `why-${at}-${name}.png`), Buffer.from(data, 'base64'));
      };
      await send('Page.setFontSizes', { fontSizes: large ? { standard: 32, fixed: 26 } : { standard: 16, fixed: 13 } });
      await view(width, theme, 844);
      await open('/', `${EDITOR}?.readOnly === false && !${query('#check')}.hasAttribute('disabled')`, theme);
      await evaluate('document.fonts.ready.then(() => true)');
      await paint();
      const before = await evaluate(PLACES);
      await shot('1-before');

      // With the keyboard: one Tab on from Check page, and Enter goes back to it.
      await evaluate(`${query(CHECK)}.focus()`);
      await press('Tab');
      ok(await evaluate(is(PUBLISH)), `${at}: Tab reaches it while it waits`);
      deepEqual(await evaluate(`(({ ariaDisabled, title }) => [ariaDisabled, title])(${query(PUBLISH)})`),
        ['true', 'Run Check page first'], at);
      await shot('2-focus');
      await press('Enter');
      ok(await evaluate(is(CHECK)), `${at}: focus is on Check page`);
      const said = await until(() => evaluate(SAID), ({ seen }) => seen);
      deepEqual(said, { text: 'Run Check page first.', seen: true, inside: true, page: true }, at);
      deepEqual(await evaluate(PLACES), before, `${at}: nothing moves`);
      await shot('3-check-first');

      await press('Enter');
      await until(() => evaluate(`${query('#proof-state')}.textContent`), (text) => text === 'Blocked');
      equal(await evaluate(`${query(WHY)}.textContent`), '', `${at}: that answer is over`);
      await evaluate('scrollTo(0, 0)');
      await click(PUBLISH);
      ok(await evaluate(is(SHOW)), `${at}: focus is on the first thing to mend`);
      const next = await until(() => evaluate(SAID), ({ seen }) => seen);
      deepEqual(next, { text: 'Fix the issue in Proof first.', seen: true, inside: true, page: true }, at);
      const [top, bottom, high] = await evaluate(`(({ top, bottom }) => [top, bottom, innerHeight])(
        ${query(SHOW)}.getBoundingClientRect())`);
      ok(top >= 0 && bottom <= high, `${at}: it is whole in the window (${top}–${bottom} of ${high})`);
      equal(await evaluate(`${query('#proof-next')}.hidden`), true, `${at}: nothing is published`);
      await shot('4-blocked');
      await evaluate('scrollTo(0, 0)');
      await paint();
      deepEqual(await evaluate(PLACES), before, `${at}: nothing moves`);

      // A save that failed says so in the bar, and stays there. Space on Publish request leads to its button.
      await evaluate(NO_TRIES);
      await evaluate(`(() => {
        const real = window.fetch;
        window.fetch = async (path, init) => {
          if (path !== '/api/draft' || init?.method !== 'PUT') return real(path, init);
          window.fetch = real;
          return Response.json({ error: 'Save failed' }, { status: 500 });
        };
        ${EDITOR}.apply({ op: 'patch-block', id: 'body', set: { text: 'Start at the gate, ${at}.' } });
      })()`);
      await until(() => evaluate(`${EDITOR}.hasAttribute('draft-unsaved') && !${query(RETRY)}.closest('[hidden]')`),
        Boolean);
      await evaluate(`${query(PUBLISH)}.focus()`);
      await press(' ');
      ok(await evaluate(is(RETRY)), `${at}: focus is on Retry save`);
      const error = await evaluate(`${query('#draft-error')}.textContent`);
      ok(error.startsWith('Draft not saved.'), `${at}: ${error}`);
      deepEqual(await evaluate(`[${query('#draft-error')}.checkVisibility(), ${query(WHY)}.textContent]`), [true, ''],
        `${at}: the error keeps its place`);
      await shot('5-not-saved');
      await press('Enter');
      await until(() => evaluate(`!${EDITOR}.hasAttribute('draft-unsaved') && !${EDITOR}.hasAttribute('draft-saving')`),
        Boolean);
    }
  });

for (const scrolls of [false, true]) test(`a press with a text open waits for its save, then hears what comes first${
  scrolls ? ', where the author has scrolled to' : ''}`, {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const { view, open, evaluate, send, click, key } = await lookTab(t, scrolls ? LONG : PAGE, undefined,
    { mouse: true });
  await view(1440, 'light', 500);
  await open('/', `${EDITOR}?.readOnly === false && !${query('#check')}.hasAttribute('disabled')`, 'light');
  await evaluate(`{ const real = fetch, go = new Promise((done) => { window.letSave = done; });
    window.fetch = async (path, init) => {
      const answer = await real(path, init);
      if (init?.method === 'PUT') await go;
      return answer; }; }`);
  await evaluate(`${EDITOR}.focusBlock('body')`);
  await key('Enter');
  await until(() => evaluate("document.activeElement?.localName === 'textarea'"), Boolean);
  await send('Input.insertText', { text: ' Then right.' });
  await evaluate('scrollTo(0, 0)');
  await click(PUBLISH);
  const words = () => evaluate(`${query(WHY)}.textContent`);
  await until(words, (text) => text === 'Wait for the save to finish.');
  deepEqual(await evaluate(`[${EDITOR}.hasAttribute('readonly'), ${EDITOR}.getAttribute('draft-saving')]`),
    [false, 'save'], 'the author can write on');
  ok(await evaluate(is(PUBLISH)), 'focus stays meanwhile');
  if (scrolls) {
    deepEqual(await evaluate(`[scrollY, document.documentElement.scrollHeight >= innerHeight + 200,
      !!document.elementFromPoint(700, 300).closest('[data-slot=agility-canvas]')]`), [0, true, true],
    'at the top, with room below, and the wheel over the page and not over a panel');
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 300, deltaX: 0, deltaY: 200 });
    await until(() => evaluate('scrollY'), (y) => y > 100);
    // The wheel's own movement has ended once ten frames stand still.
    await evaluate(`new Promise((done) => { let y = -1, stands = 0; const look = () => {
      stands = scrollY === y ? stands + 1 : 0; y = scrollY;
      stands < 10 ? requestAnimationFrame(look) : done(true); }; look(); })`);
  }
  const y = await evaluate('scrollY');
  await evaluate('letSave()');
  await until(words, (text) => text === 'Run Check page first.');
  ok(await evaluate(is(scrolls ? PUBLISH : CHECK)), 'only an author who waited is led to Check page');
  if (scrolls) equal(await evaluate('scrollY'), y, 'the page stays');
  const { section } = await evaluate("fetch('/api/draft').then((answer) => answer.json())");
  ok(section.blocks.some(({ text }) => /Then right\.$/.test(text ?? '')), 'the words are stored');
});
