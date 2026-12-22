// Two blocks put side by side in an article change those two and no other: every other block keeps its typeface, size,
// line height, ink and left edge, and the page its ground, in the editor, for readers and in the email. One Undo brings
// the page back. No words cover other words at the widths a desktop, a small laptop, a tablet and a phone have.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;
const LONG = 'The first boats go out at eight. Bring a warm coat, for the wind on the river is colder than it looks '
  + 'from the bank, and be back before the bridge closes at dusk.';
const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'A quiet day on the river' },
  { id: 'lead', type: 'paragraph', text: 'Rent a boat for an hour or a day. We open when the ice is gone.' },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A shape', caption: 'By the old bridge.' },
  { id: 'text', type: 'paragraph', text: LONG },
  { id: 'part', type: 'heading', level: 2, heading: 'Before you come' },
  { id: 'points', type: 'list', items: ['A towel', 'A padlock', 'Something to eat'] },
  { id: 'button', type: 'action', label: 'See prices', href: '/prices' },
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const KEPT = BLOCKS.map(({ id }) => id).filter((id) => id !== 'photo' && id !== 'text');
const BESIDE = [['photo', [3, 5, 4, 13]], ['text', [3, 13, 4, 21]], ['part', [4, 5, 5, 21]],
  ['points', [5, 5, 6, 21]], ['button', [6, 5, 7, 21]]]
  .map(([id, area]) => ({ op: 'place', frame: 'wide', id, area }));
const EDITOR = '[data-slot=agility-canvas]:not([hidden])';

/** The look of every kept block, and each pair of blocks whose painted words meet. @param {string} root */
const READ = (root) => `(async () => {
  await document.fonts.ready;
  const grid = ${query(root)};
  const from = grid.getBoundingClientRect(), look = {}, words = [];
  for (const block of grid.children) {
    const id = block.dataset.blockId ?? block.querySelector('[data-block]')?.dataset.block;
    const node = block.firstElementChild;
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), range = document.createRange();
    let left = Infinity;
    for (let at = walk.nextNode(); at; at = walk.nextNode()) {
      if (!at.data.trim()) continue;
      range.selectNodeContents(at);
      for (const { left: l, right: r, top: t, bottom: b, width } of range.getClientRects()) {
        if (width) { left = Math.min(left, l); words.push({ id, l, r, t: t + 2, b: b - 2 }); }
      }
    }
    if (!${JSON.stringify(KEPT)}.includes(id)) continue;
    const css = getComputedStyle(node);
    look[id] = { face: css.fontFamily, size: css.fontSize, leading: css.lineHeight, ink: css.color,
      left: Math.round((left - from.left) * 10) / 10, width: Math.round(block.getBoundingClientRect().width) };
  }
  const covered = new Set();
  for (const a of words) for (const b of words) {
    if (a.id < b.id && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) covered.add(a.id + ' and ' + b.id);
  }
  return { look, ground: getComputedStyle(grid).backgroundColor, covered: [...covered] };
})()`;
const MAIL = `(async () => { const doc = await ${mailCopyIn()};
  if (!doc?.querySelector('[data-block-id=button]')) return null;
  return Object.fromEntries(${JSON.stringify(KEPT)}.map((id) => {
    const cell = doc.querySelector('[data-block-id=' + id + ']');
    const css = doc.defaultView.getComputedStyle(cell.querySelector('h1,h2,p,li,a') ?? cell);
    return [id, [css.fontFamily, css.fontSize, css.lineHeight, css.textAlign]]; })); })()`;

test('two blocks side by side leave the look of every other block alone, and one Undo takes them apart', {
  timeout: 240000, skip: !findChrome(),
}, async (t) => {
  const { view, open, evaluate, capture, choose, seed, send } = await lookTab(t, BLOCKS, CAPTURES);
  const live = '[data-section]';
  /** Every surface at every width. @param {string} stage */
  const read = async (stage) => {
    /** @type {Record<string, any>} */ const out = {};
    for (const width of [1440, 1024, 768, 390]) for (const theme of width === 1440 || width === 390
      ? ['dark', 'light'] : ['light']) {
      await view(width, theme);
      await open('/live', `!!${query('[data-block=button]')}`, theme);
      out[`reader ${width} ${theme}`] = await evaluate(READ(live));
      await capture(`${stage}-reader-${width}-${theme}`, live);
      await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
      out[`editor ${width} ${theme}`] = await evaluate(READ(EDITOR));
      await capture(`${stage}-editor-${width}-${theme}`, EDITOR);
    }
    for (const theme of ['dark', 'light']) {
      await view(1440, theme, 2400); // Tall enough for the preview to show the whole email.
      await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
      await choose('email');
      out[`email ${theme}`] = await until(() => evaluate(MAIL), Boolean);
      await capture(`${stage}-email-${theme}`, '#mail-preview [data-slot=agility-mail-stage]');
      await choose('web');
    }
    return out;
  };
  const saved = async (/** @type {string} */ area) => { await until(() => evaluate(
    `fetch('/api/draft').then((r) => r.json()).then((d) => d.section.layout.frames.wide.places.text.area.join())`),
  (now) => now === area); };

  const before = await read('before');
  equal(await evaluate(`${query('bp-agility')}.apply(${JSON.stringify(BESIDE)}, 'Side by side')`), true);
  await saved('3,13,4,21');
  const beside = await read('beside');
  /** @type {string[]} */ const wrong = [];
  for (const [where, page] of Object.entries(beside)) {
    if (page.covered?.length) wrong.push(`${where}: ${page.covered.join(', ')} cover each other`);
    const was = before[where];
    if (JSON.stringify(page.look ?? page) !== JSON.stringify(was.look ?? was) || page.ground !== was.ground) {
      wrong.push(`${where}: ${JSON.stringify(was)}\n  became ${JSON.stringify(page)}`);
    }
  }
  equal(wrong.join('\n'), '');

  // One Undo, by the key an author presses.
  await view(1440, 'light');
  await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
  const edge = (/** @type {string} */ id) => evaluate(`${query(`[data-block-id=${id}]`)}.getBoundingClientRect().left`);
  ok(await edge('text') > await edge('photo') + 200, 'the two stand side by side');
  await evaluate(`${query('[data-block-id=text]')}.focus()`);
  for (const type of ['rawKeyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
  }
  await saved('4,5,5,21');
  equal(await edge('text'), await edge('photo'));
  deepEqual((await evaluate(READ(EDITOR))).look, before['editor 1440 light'].look);
  // A page without the choice is a plain grid, as before.
  await seed(BLOCKS, (section) => { section.layout.article = false; });
  await open('/live', `!!${query('[data-block=button]')}`, 'light');
  equal(await evaluate(`${query(live)}.hasAttribute('data-article')`), false);
});
