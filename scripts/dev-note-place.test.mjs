// In Chrome: the note's one fixed place in the bar. Nothing on the page moves when it speaks. It is whole in the window
// wherever the page is scrolled to, and it lies over no control, no message about saving and not the panel. While the
// bar is in the window it lies over no words either. At 1440, 768 and 390 px, with text at 100 and 200 %, and with the
// width controls open or folded. AGILITY_EVIDENCE_DIR keeps pictures.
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
  const over = [...document.querySelectorAll('a[href], button, input, select, textarea, #draft-error, #reset-status, '
    + '.inspector')].filter(c => !note.contains(c) && !canvas.contains(c) && meets(c.getBoundingClientRect())).map(named);
  if (${query('[data-slot=agility-said]')}.getBoundingClientRect().top >= 0) {
    const walk = document.createTreeWalker(canvas, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      if ([...range.getClientRects()].some(meets)) over.push(walk.currentNode.data.slice(0, 40));
    }
  }
  const hit = document.elementFromPoint(n.left + Math.min(20, n.width / 2), (n.top + n.bottom) / 2);
  return { over, whole: n.top >= 0 && n.bottom <= innerHeight && n.left >= 0 && n.right <= innerWidth && n.height > 0,
    top: note.contains(hit) };
})()`;

for (const width of [1440, 768, 390]) for (const size of [16, 32]) {
  test(`the note at ${width} px, ${size} px text`, { timeout: 120000, skip: !findChrome() }, async t => {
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
    // Messages about saving stand in the page as after a refusal.
    await evaluate(`${query('#draft-error')}.textContent = 'Not saved. The server said no. Your edits are still here.';
      ${query('#reset-status')}.textContent = 'Undo starts over from the page before the reset.'; true`);
    const top = () => evaluate(`Math.round(${query(canvas)}.getBoundingClientRect().top + scrollY)`);
    const at = name => evaluate(READ).then(({ over, ...seen }) =>
      deepEqual({ over, ...seen }, { over: [], whole: true, top: true }, name));
    for (const fold of [false, true]) {
      if (fold) await evaluate(`${query(FOLD)}?.click(); true`);
      await paint();
      const rest = await top();
      ok(await evaluate(`${editor}.focusBlock('b3')`));
      await key('ArrowDown', 'ArrowDown', 1);
      await saved();
      await key('ArrowUp', 'ArrowUp', 1);
      await saved();
      const said = await evaluate(`${query(NOTE)}.textContent`);
      equal(said, `Moved Heading “Warm water from the harbour and the old engine”. Block 4 of 10. The ${
        width === 390 ? 'wide' : 'phone'} page follows.`);
      equal(await top(), rest, 'nothing moves when the note speaks');
      for (let y = 0; y <= 900; y += 30) {
        await evaluate(`scrollTo(0, ${y}); true`);
        await paint();
        await at(`folded ${fold}, scrolled ${y}`);
        if (y === 0 || y === 900) await shot(`${fold ? 'folded' : 'open'}-${y}`);
      }
      await evaluate('scrollTo(0, 0); true');
    }
  });
}
