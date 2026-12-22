// In Chrome: the one fixed place for words, in the bar. Nothing on the page moves when it speaks. It is whole in the
// window wherever the page is scrolled to, and it lies over no control and not the panel. While
// the bar is in the window it lies over no words either. At 1440, 768 and 390 px, with text at 100 and 200 %, and with
// the width controls open or folded. A refused save goes first. AGILITY_EVIDENCE_DIR keeps pictures.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const words = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
const blocks = Array.from({ length: 10 }, (_, i) => i % 3 ? { id: 'b' + i, type: 'paragraph', text: words.repeat(2) }
  : { id: 'b' + i, type: 'heading', level: i ? 2 : 1, heading: 'Warm water from the harbour and the old engine' })
  .map((b, i) => ({ ...b, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const editor = query('bp-agility'), canvas = '[data-slot=agility-canvas]', NOTE = '[data-slot=agility-key-note]';
const FOLD = '[data-slot=agility-viewport-bar] > ui-button [data-slot=button]';

/** What the note lies over now, by name, and whether it is whole in the window and drawn on top. */
const READ = `(() => {
  const note = ${query(NOTE)}, n = note.getBoundingClientRect(), canvas = ${query(canvas)};
  const meets = r => r.width > 0 && r.height > 0 && n.left < r.right - 0.5 && r.left < n.right - 0.5
    && n.top < r.bottom - 0.5 && r.top < n.bottom - 0.5;
  const named = c => (c.textContent || c.ariaLabel || c.localName).trim().slice(0, 40);
  const controls = document.querySelectorAll('a[href], button, input, select, textarea, .inspector');
  const over = [...controls].filter(c => !note.contains(c) && !canvas.contains(c))
    .filter(c => meets(c.getBoundingClientRect())).map(named);
  // A page scrolled up under the bar's line is out of sight there, as at any edge of the window.
  if (${query('[data-slot=agility-bar]')}.getBoundingClientRect().bottom >= 21) {
    const walk = document.createTreeWalker(canvas, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      if ([...range.getClientRects()].some(meets)) over.push(walk.currentNode.data.slice(0, 40));
    }
  }
  const hit = document.elementFromPoint(n.left + Math.min(20, n.width / 2), (n.top + n.bottom) / 2);
  // The page's own head can be so tall that the bar is still below what is seen, with the block and all.
  const room = Math.min(innerHeight, ...[...document.querySelectorAll('.inspector')]
    .filter(p => getComputedStyle(p).position === 'sticky').map(p => p.getBoundingClientRect().top));
  const below = ${query('[data-slot=agility-said]')}?.getBoundingClientRect().bottom > room;
  return { below, over,
    whole: n.top >= 0 && n.bottom <= innerHeight && n.left >= 0 && n.right <= innerWidth && n.height > 0,
    top: note.contains(hit) };
})()`;

for (const width of [1440, 768, 390]) for (const size of [16, 32]) {
  test(`the note's place at ${width} px, ${size} px text`, { timeout: 120000, skip: !findChrome() }, async t => {
    const tab = await lookTab(t, blocks), { view, open, evaluate, send, key } = tab;
    const paint = () => evaluate('new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))'
      + '.then(() => true)');
    const shot = async name => {
      if (!process.env.AGILITY_EVIDENCE_DIR) return;
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      await writeFile(join(process.env.AGILITY_EVIDENCE_DIR, `note-${width}-${size}-${name}.jpg`),
        Buffer.from(data, 'base64'));
    };
    const saved = () => until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
      .then(d => ${editor}.readOnly === false && String(d.rev) === ${editor}.rev)`), Boolean);
    await send('Page.setFontSizes', { fontSizes: { standard: size, fixed: size === 32 ? 26 : 13 } });
    await view(width, 'light', width === 390 ? 844 : 900);
    await open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
    const top = () => evaluate(`Math.round(${query(canvas)}.getBoundingClientRect().top + scrollY)`);
    for (const fold of [false, true]) {
      if (fold) await evaluate(`${query(FOLD)}?.click(); true`);
      await paint();
      const rest = await top();
      equal(await evaluate(`${query(NOTE)}.textContent`), '');
      ok(await evaluate(`${editor}.focusBlock('b3')`));
      await key('ArrowDown', 'ArrowDown', 1);
      await saved();
      await key('ArrowUp', 'ArrowUp', 1);
      await saved();
      const said = await evaluate(`${query(NOTE)}.textContent`);
      const other = await evaluate(`${editor}.frame`) === 'compact' ? 'wide' : 'phone';
      equal(said, 'Moved Heading “Warm water from the harbour and the old engine”. '
        + `Block 4 of 10. The ${other} page follows.`);
      equal(await top(), rest, 'nothing moves when the note speaks');
      await paint();
      deepEqual(await evaluate(READ), { below: false, over: [], whole: true, top: true }, 'just after the keys');
      const wrong = [], start = await evaluate(`Math.max(0, Math.round(${query('[data-slot=agility-bar]')}
        .getBoundingClientRect().top + scrollY) - 300)`);
      let seen = 0;
      for (let y = start; y <= start + 1200; y += 30) {
        await evaluate(`scrollTo(0, ${y}); true`);
        await paint();
        const { below, over, whole, top: drawn } = await evaluate(READ);
        if (below && !seen) continue;
        seen++;
        if (over.length || !whole || !drawn) wrong.push({ y, below, over, whole, drawn });
        if (seen === 1 || seen === 25) await shot(`${fold ? 'folded' : 'open'}-${seen}`);
      }
      ok(seen > 25, `read at ${seen} places`);
      deepEqual(wrong, [], `folded: ${fold}`);
      await evaluate(`scrollTo(0, 0); ${editor}.focusBlock('b4')`);
    }
  });
}

for (const [width, theme] of /** @type {const} */ ([[1440, 'light'], [390, 'dark']])) {
  test(`a refused save stands in the place, ahead of the move, with its button, at ${width} px`, {
    timeout: 90000, skip: !findChrome(),
  }, async t => {
    const tab = await lookTab(t, blocks), { view, open, evaluate, send, key } = tab;
    await view(width, theme, width === 390 ? 844 : 900);
    await open('/', `${editor}?.readOnly === false && !!${editor}.section`, theme);
    await evaluate(`${editor}.focusBlock('b6')`);
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['*/api/*'] });
    await key('ArrowDown', 'ArrowDown', 1);
    const seen = selector => evaluate(`(() => { const node = ${query(selector)}, r = node.getBoundingClientRect();
      return r.width > 9 && r.top >= 0 && r.bottom <= innerHeight
        && node.contains(document.elementFromPoint(r.left + 8, r.top + r.height / 2)); })()`);
    const said = () => evaluate(`${query('#draft-error')}.textContent`);
    await until(said, words => /^Draft not saved\./.test(words));
    await until(() => seen('#retry-save button'), Boolean);
    ok(await evaluate('scrollY > 0'), 'the page is scrolled');
    deepEqual([await seen('#draft-error'), await seen(NOTE)], [true, false]);
    if (process.env.AGILITY_EVIDENCE_DIR) {
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      await writeFile(join(process.env.AGILITY_EVIDENCE_DIR, `refused-${width}.jpg`), Buffer.from(data, 'base64'));
    }
    await send('Network.setBlockedURLs', { urls: [] });
    await evaluate(`${query('#retry-save button')}.click(); true`);
    await until(said, words => words === 'Saved.');
    await until(() => seen(NOTE), Boolean);
    equal(await evaluate(`${query(NOTE)}.dataset.said`), 'Moved to block 8 of 10.', 'the move is back');
  });
}

test('by touch, a tap outside saves the open words, as the note says', {
  timeout: 60000, skip: !findChrome(),
}, async t => {
  const tab = await lookTab(t, blocks), { view, open, evaluate, send, key } = tab;
  await view(390, 'light', 844);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
  await evaluate(`${editor}.focusBlock('b1')`);
  await key('Enter');
  await until(() => evaluate("document.activeElement?.localName === 'textarea'"), Boolean);
  equal(await evaluate(`${query(NOTE)}.dataset.said`), 'Tap outside to save.');
  await send('Input.insertText', { text: 'New. ' });
  // On another block, where the finger can reach it.
  const at = await evaluate(`(() => { for (const block of document.querySelectorAll('${canvas} [data-block-id]')) {
    const r = block.getBoundingClientRect(), x = r.left + 20, y = (r.top + r.bottom) / 2;
    if (block.dataset.blockId !== 'b1' && block.contains(document.elementFromPoint(x, y))) return { x, y }; } })()`);
  ok(at, 'another block is in view');
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
    .then(d => d.section.blocks[1].text.includes('New. '))`), Boolean);
});
