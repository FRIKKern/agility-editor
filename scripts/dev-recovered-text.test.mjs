// In Chrome: texts that have lost their place on the page wait behind one button in the bar. On a wide page the button
// is at the bar's far right and nothing on the page moves for it. On a phone it has a row of its own: the page moves
// once as it comes and once as it goes, and not for any message in between. All the words can be read and copied.
// Set AGILITY_EVIDENCE_DIR to save the window as recovered-<width>-<text>-<what>-<light|dark>.png.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const EDITOR = query('bp-agility'), OPEN = '[data-slot=agility-text]', CANVAS = query('[data-slot=agility-canvas]');
const BUTTON = '[data-slot=agility-recovered] [data-slot=button]', DIALOG = '[data-agility-keeps-text]';
const SOME = 'Some text wasn’t saved.';
const LONG = 'We open at nine on Friday, and lunch is free for all who come by boat. '.repeat(14).trim();
const at = (/** @type {number} */ row) => ({ wide: [row, 5, row + 1, 21], compact: [row, 1, row + 1, 9] });
/** @type {any[]} */ const blocks = [
  { id: 'h1', type: 'heading', level: 1, heading: 'Harbour notes', ...at(1) },
  { id: 'p1', type: 'paragraph', text: 'The lamp stands here.', ...at(2) },
  { id: 'p2', type: 'paragraph', text: 'The boat leaves at four.', ...at(3) },
  ...Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, type: 'paragraph', text: `Stop ${i + 1} is by the water.`,
    ...at(4 + i) }))];
/** What is seen of the bar, and where the page under it begins. */
const LOOK = `(() => {
  const box = (node) => { const r = node?.getBoundingClientRect(); return r?.width > 9 && r.height > 9 ? r : null; };
  const said = [...document.querySelectorAll('[data-slot=agility-said-line] > div')].filter((n) => !n.hidden)
    .map((n) => n.firstElementChild).filter((n) => box(n)).map((n) => n.dataset.said ?? n.textContent).filter(Boolean);
  const button = box(${query(BUTTON)}), bar = ${query('[data-slot=agility-bar]')}.getBoundingClientRect();
  const round = (r) => r && [r.left, r.top, r.right, r.bottom].map(Math.round);
  return { said, button: round(button), end: button && Math.round(bar.right - button.right),
    inside: !button || (button.left >= 0 && button.right <= innerWidth), page: Math.round(${CANVAS}
      .getBoundingClientRect().top + scrollY), sideways: document.documentElement.scrollWidth > innerWidth };
})()`;

/** @type {[number, number, 'light' | 'dark'][]} */
const LOOKS = [[1440, 16, 'light'], [1440, 16, 'dark'], [390, 16, 'light'], [390, 16, 'dark'], [390, 32, 'light']];
for (const [width, size, theme] of LOOKS) test(`text to fetch, ${width} px, ${size} px text, ${theme}`, {
  timeout: 180000, skip: !findChrome(),
}, async (t) => {
  const phone = width === 390, tab = await lookTab(t, blocks, undefined, { mouse: !phone });
  const { view, open, evaluate, send, key, click } = tab, { press } = keyboard(tab);
  await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
  await view(width, theme, phone ? 844 : 900);
  await open('/', `${EDITOR}?.readOnly === false && !!${EDITOR}.section`, theme);
  await send('Browser.grantPermissions', { origin: await evaluate('location.origin'),
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  const still = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const look = async () => { await still(); return evaluate(LOOK); };
  const shot = async (/** @type {string} */ name) => {
    if (!DIR) return;
    await still();
    await mkdir(DIR, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(DIR, `recovered-${width}-${size}-${name}-${theme}.png`), Buffer.from(data, 'base64'));
  };
  const write = async (/** @type {string} */ id, /** @type {string} */ words) => {
    await evaluate(`${EDITOR}.focusBlock('${id}')`);
    await key('Enter');
    await until(() => evaluate(`document.activeElement?.matches('${OPEN}')`), Boolean);
    await evaluate('document.activeElement.select()');
    await send('Input.insertText', { text: words });
  };
  /** Writes in `id` while the page takes nothing, and then another page is put in. */
  const lose = async (/** @type {string} */ id, /** @type {string} */ words) => {
    await write(id, words);
    await evaluate(`${EDITOR}.readOnly = true`);
    await key('Escape');
    await until(() => evaluate(`!!${query('[data-slot=agility-not-taken]')}?.textContent`), Boolean);
    await evaluate(`{ const el = ${EDITOR}; el.section = el.section; el.readOnly = false; }`);
    await until(() => evaluate(`!!${query(BUTTON)}`), Boolean);
    await evaluate('scrollTo(0, 0)');
  };
  const say = (/** @type {string} */ text, how = {}) => evaluate(`import('/src/element/key-note.js')
    .then(({ sayKey }) => { sayKey(${CANVAS}, ${JSON.stringify(text)}, ${JSON.stringify(how)}); return true; })`);

  const before = await look();
  equal(before.button, null);
  await lose('h1', 'Harbour news');
  const first = await look();
  deepEqual(first.said, [SOME]);
  deepEqual([first.inside, first.sideways], [true, false]);
  if (phone) ok(first.page > before.page, 'it has a row of its own');
  else equal(first.page, before.page, 'nothing on the page moves');
  await shot('1-one-text');

  // Whatever is said beside it, the button and the page stay where they are, and the words are on the screen.
  const long = 'Moved to 1, 3 and 4 of 4, not on the phone page.';
  await say('Moved Heading “Harbour notes” and 2 more blocks. They are 1, 3 and 4 of 4 now, not on the phone page.',
    { short: long });
  const answer = await look();
  equal(answer.said.length, 1);
  ok(/^Moved .* not on the phone page\.$/.test(answer.said[0]), answer.said[0]);
  deepEqual([answer.button, answer.page], [first.button, first.page], 'a long answer moves nothing');
  await shot('2-long-answer');
  await say('');

  // A save that fails: Retry save, and the button in its row where there is room.
  await evaluate(`{ const real = window.fetch; window.fetch = async (path, init) => {
    if (path !== '/api/draft' || init?.method !== 'PUT') return real(path, init);
    window.fetch = real; return Response.json({ error: 'Save failed' }, { status: 500 }); };
    ${EDITOR}.apply({ op: 'patch-block', id: 'm0', set: { text: 'Stop 1 is on the hill.' } }); }`);
  const retry = query('#retry-save [data-slot=button]');
  await until(() => evaluate(`!!${retry}.offsetHeight`), Boolean);
  const failed = await look();
  deepEqual([failed.inside, failed.sideways], [true, false]);
  const other = await evaluate(`(({ left, top, right, bottom }) => [left, top, right, bottom].map(Math.round))(
    ${retry}.getBoundingClientRect())`);
  ok(other[2] <= failed.button[0] || other[3] <= failed.button[1] || other[1] >= failed.button[3],
    'none lies over the other');
  await shot('3-not-saved');
  t.diagnostic(`ROW ${await evaluate(`JSON.stringify([${retry}, ${query(BUTTON)}].map((node) => {
    const all = [];
    for (let at = node; at && all.length < 5; at = at.parentElement) {
      const r = at.getBoundingClientRect(), { margin, display, alignSelf, lineHeight } = getComputedStyle(at);
      all.push([at.dataset.slot ?? at.localName, r.top, r.height, margin, display, alignSelf, lineHeight].join(' '));
    }
    return all; }))`)}`);
  if (phone && size === 16) equal(failed.button[1], other[1], 'they share a row');
  ok(failed.end < 30, `it is at the end of the bar (${failed.end} px from it)`);
  await evaluate(`${retry}.click()`);
  await until(() => evaluate(`!${EDITOR}.hasAttribute('draft-unsaved') && !${EDITOR}.hasAttribute('draft-saving')`),
    Boolean);

  await lose('p1', LONG);
  await lose('p2', 'The boat is late.');
  equal(await evaluate(`{ const event = new Event('beforeunload', { cancelable: true }); dispatchEvent(event);
    event.defaultPrevented; }`), true, 'leaving asks');

  // With a text open: the press opens the dialog and the text stays, with its caret.
  await write('m1', 'Half a sentence');
  await evaluate('document.activeElement.setSelectionRange(4, 4)');
  if (phone) {
    // As high as a phone's window is over its keyboard. Chrome without a screen has no keyboard of its own.
    await view(width, theme, 430);
    await still();
    await evaluate("document.activeElement.scrollIntoView({ block: 'nearest', behavior: 'instant' })");
    await shot('6-writing');
    deepEqual(await evaluate(`(() => { const button = ${query(BUTTON)}, r = button.getBoundingClientRect();
      const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const box = document.activeElement.getBoundingClientRect();
      return { window: r.top >= 0 && r.bottom <= innerHeight, free: button.contains(under) || under === button,
        words: box.top < innerHeight && box.bottom > r.bottom }; })()`), { window: true, free: true, words: true },
    'a finger reaches the button while the author writes, and the words are in the window too');
  }
  await click(BUTTON);
  if (phone) await view(width, theme, 844);
  await until(() => evaluate(`!!${query(DIALOG)}?.contains(document.activeElement)`), Boolean);
  const inside = await evaluate(`(() => { const panel = ${query(DIALOG)}, r = panel.getBoundingClientRect();
    const close = [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Close').getBoundingClientRect();
    return { texts: [...panel.querySelectorAll('section')].map((s) => s.querySelector('[data-slot]').textContent),
      close: close.top >= r.top && close.bottom <= Math.min(r.bottom, innerHeight), fits: r.left >= 0
        && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; })()`);
  deepEqual(inside, { texts: ['The boat is late.', LONG, 'Harbour news'], close: true, fits: true });
  await still();
  deepEqual(await evaluate('[document.activeElement.dataset.slot, document.activeElement.scrollTop]'),
    ['agility-recovered-list', 0], 'it begins at the top, with what the first text is');
  const [more, fade] = await evaluate(`(() => { const list = ${query('[data-slot=agility-recovered-list]')};
    const { opacity } = ${query('[data-slot=agility-recovered-fade]')}.style;
    return [list.scrollHeight - list.clientHeight, +opacity]; })()`);
  equal(fade > 0, more > 0, `the fade says whether there is more below (${more} px)`);
  await shot('4-dialog');
  const inDialog = (/** @type {string} */ name, nth = 0) => evaluate(`[...${query(DIALOG)}.querySelectorAll('button')]
    .filter((b) => b.textContent === '${name}')[${nth}].click()`);
  await inDialog('Copy text', 1);
  await until(() => evaluate(`${query(DIALOG)}.textContent.includes('Copied.')`), Boolean);
  equal(await evaluate('navigator.clipboard.readText()'), LONG);
  await inDialog('Remove');
  await until(() => evaluate(`document.activeElement.textContent`), (text) => text === 'Undo');
  await shot('5-removed');
  await press('Escape');
  await until(() => evaluate(`document.activeElement?.matches('${OPEN}')`), Boolean);
  deepEqual(await evaluate('[document.activeElement.value, document.activeElement.selectionStart]'),
    ['Half a sentence', 4], 'the open text and its caret');
  await key('Escape');
  await until(() => evaluate(`!${query(OPEN)}`), Boolean);

  // Seen, only the button is left. When the last text is removed it goes, and the page is as it was.
  ok(!(await look()).said.includes(SOME));
  await evaluate('scrollTo(0, 0)');
  await click(BUTTON);
  await until(() => evaluate(`${query(DIALOG)}.querySelectorAll('section').length`), (count) => count === 2);
  await inDialog('Remove');
  await inDialog('Remove');
  await inDialog('Close');
  await until(() => evaluate(`!${query(BUTTON)}`), Boolean);
  equal((await look()).page, before.page, 'the page is back where it was');
});
