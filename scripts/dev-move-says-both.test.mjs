// In Chrome: the words after a move, from the wide page and from the phone, by key and by a real drag. The note stays
// inside the window and off the words that moved, also on a phone with text at 200 %.
// AGILITY_BOTH_SHOTS=<folder> keeps pictures.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const SHOTS = process.env.AGILITY_BOTH_SHOTS;
const blocks = [
  { id: 'title', type: 'heading', level: 1, heading: 'A day at the river' },
  { id: 'p1', type: 'paragraph', text: 'We arrived early.' },
  { id: 'warm', type: 'heading', level: 2, heading: 'Warm water from the harbour and the old engine' },
  { id: 'p2', type: 'paragraph', text: 'That third Tuesday the water was warm.' },
  { id: 'p3', type: 'paragraph', text: 'The doors close at nine.' },
].map((b, i) => ({ ...b, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const editor = query('bp-agility'), canvas = '[data-slot=agility-canvas]';
const ready = `${editor}?.readOnly === false && !!${editor}.section`;
const node = id => query(`${canvas} [data-block-id=${id}]`);
const OTHER = { 1440: 'phone', 390: 'wide' };

for (const [width, large] of /** @type {const} */ ([[1440, false], [390, false], [390, true]])) {
  test(`the words after a move at ${width}${large ? ' with 200 % text' : ''}`, {
    timeout: 120000, skip: !findChrome(),
  }, async t => {
    const tab = await lookTab(t, blocks), { view, open, evaluate, send, key } = tab;
    const frame = 'new Promise(requestAnimationFrame)';
    const paint = () => evaluate(`${frame}.then(() => ${frame}).then(() => true)`);
    const shot = async name => {
      if (!SHOTS) return;
      await mkdir(SHOTS, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
      await writeFile(join(SHOTS, `${name}-${width}${large ? '-large' : ''}.jpg`), Buffer.from(data, 'base64'));
    };
    const start = async name => {
      await tab.seed(blocks);
      await open('/?case=' + name, ready, 'light');
      if (large) await evaluate("document.documentElement.style.fontSize = '200%'; true");
      await until(() => evaluate(`${editor}.frame`), frame => frame === (width === 390 ? 'compact' : 'wide'));
      await evaluate('document.fonts.ready.then(() => true)');
      await paint();
    };
    /** The note, whether all of it is in the window, and the moved blocks whose words it covers. */
    const said = async ids => {
      await until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
        .then(d => ${ready} && String(d.rev) === ${editor}.rev)`), Boolean);
      await paint();
      return evaluate(`(() => {
        const note = ${query('[data-slot=agility-key-note]')}, box = note.getBoundingClientRect();
        const covers = id => {
          const range = document.createRange();
          range.selectNodeContents(${query(canvas)}.querySelector('[data-block-id=' + id + ']'));
          return [...range.getClientRects()].some(r => r.width > 1 && r.height > 1 && r.left < box.right
            && box.left < r.right && r.top < box.bottom && box.top < r.bottom);
        };
        return { words: note.textContent, inside: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0
          && box.right <= document.documentElement.clientWidth && note.scrollWidth <= note.clientWidth
          && note.scrollHeight <= note.clientHeight, height: Math.round(box.height),
          covers: ${JSON.stringify(ids)}.filter(covers) };
      })()`);
    };
    const check = async (ids, name) => {
      const seen = await said(ids);
      await shot(name);
      t.diagnostic(JSON.stringify({ name, ...seen }));
      ok(seen.words.endsWith(` The ${OTHER[width]} page follows.`), seen.words);
      deepEqual([seen.inside, seen.covers], [true, []], name);
      return seen.words;
    };
    await view(width, 'light', width === 390 ? 844 : 900);

    await start('key');
    ok(await evaluate(`${editor}.focusBlock('warm')`));
    await key('ArrowUp', 'ArrowUp', 1);
    match(await check(['warm'], 'key'), /^Moved Heading “Warm water.+”\. Block 2 of 5\./);

    await start('part');
    await evaluate(`${editor}.focusBlock('warm')`);
    await key('ArrowDown', 'ArrowDown', 8);
    await key('ArrowUp', 'ArrowUp', 1);
    match(await check(['warm', 'p2'], 'part'), /and 1 more block\. Blocks 2 and 3 of 5\./);

    await start('drag');
    await evaluate(`${editor}.focusBlock('warm')`);
    await paint();
    const at = await evaluate(`(async () => {
      ${node('warm')}.scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      const from = ${node('warm')}.getBoundingClientRect(), to = ${node('p1')}.getBoundingClientRect();
      const y = from.top + from.height / 2;
      // Its upper edge just past the middle of the text above it. With large text it is taller than what stands there.
      return { x: from.left + from.width / 3, y, end: y + to.top + to.height / 2 - from.top - 3 };
    })()`);
    const mouse = (type, y, buttons) => send('Input.dispatchMouseEvent',
      { type, x: at.x, y, button: 'left', buttons, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    await mouse('mousePressed', at.y, 1);
    await mouse('mouseMoved', at.y - 8, 1);
    await mouse('mouseMoved', at.end, 1);
    await until(() => evaluate(`!!${query(canvas + ' [data-slot=agility-ghost]')}`), Boolean);
    await mouse('mouseReleased', at.end, 0);
    equal(await until(() => evaluate(`${editor}.section.blocks.map(b => b.id).join()`),
      order => order === 'title,warm,p1,p2,p3'), 'title,warm,p1,p2,p3');
    match(await check(['warm'], 'drag'), /^Moved Heading “Warm water.+”\. Block 2 of 5\./);
  });
}
