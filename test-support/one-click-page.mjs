// A page with every way letters are drawn, for a mouse in Chrome (scripts/dev-one-click.test.mjs and
// scripts/dev-block-handle.test.mjs): lines that break, two spaces, line breaks, words from right to left, an emoji, an
// empty text, a quote, and a heading beside a text. AGILITY_EVIDENCE_DIR keeps pictures.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findChrome } from '../scripts/lib/chrome.mjs';
import { lookTab, query } from './look-tab.mjs';

export const OPTIONS = { timeout: 180000, skip: !findChrome() };
export const editor = query('bp-agility');
export const node = (/** @type {string} */ id) => query(`[data-slot=agility-canvas] [data-block-id="${id}"]`);
export const long = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
export const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'A year at the bathhouse by the harbour' },
  { id: 'long', type: 'paragraph', text: long.repeat(3).trim() },
  { id: 'spaces', type: 'paragraph', text: 'Two  spaces  and  more' },
  { id: 'poem', type: 'paragraph', text: 'One line\nand another\n\nand the last' },
  { id: 'rtl', type: 'paragraph',
    text: 'המים מגיעים מהנמל ומתחממים במנוע הישן לפני שהם מגיעים לבריכה. '.repeat(3).trim() },
  { id: 'emoji', type: 'paragraph', text: 'Warm 👩‍👧 water, café' },
  { id: 'quote', type: 'quote', text: long.repeat(2).trim(), attribution: 'The keeper' },
  { id: 'list', type: 'list', items: ['Bring a towel', 'Bring soap'] },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A boat by the pier' },
  { id: 'empty', type: 'paragraph', text: '' },
  { id: 'left', type: 'heading', level: 2, heading: 'Warm water from the harbour' },
  { id: 'right', type: 'paragraph', text: long },
  { id: 'last', type: 'paragraph', text: 'The doors close at nine.' },
].map((block, i) => {
  // "left" and "right" stand side by side.
  const row = i - Number(i > 10) + 1, [from, to] = block.id === 'left' ? [1, 9] : block.id === 'right' ? [13, 25]
    : [5, 21];
  return { ...block, wide: [row, from, row + 1, to], compact: [i + 1, 1, i + 2, 9] };
});

/** @param {any} t */
export async function openPage(t, width = 1440,
  { font = 16, scale = 1, theme = 'light', blocks = /** @type {any[]} */ (BLOCKS) } = {}) {
  const tab = await lookTab(t, blocks, undefined, { mouse: true }), { send, evaluate } = tab;
  await tab.view(width, theme, 900);
  if (scale !== 1) {
    await send('Emulation.setDeviceMetricsOverride', { width: Math.round(width / scale), height: 720,
      deviceScaleFactor: scale, mobile: false });
  }
  await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 13 } });
  await tab.open('/', `${editor}?.readOnly === false && !!${editor}.section`, theme);
  await evaluate('document.fonts.ready.then(() => true)');
  const paint = () => evaluate('new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))'
    + '.then(() => true)');
  const mouse = (/** @type {string} */ type, /** @type {any} */ at, buttons = 0) =>
    send('Input.dispatchMouseEvent', { type, ...at, buttons, ...(type === 'mouseMoved'
      ? { button: buttons ? 'left' : 'none' } : { button: 'left', clickCount: at.clickCount ?? 1 }) });
  /** Down, up, and what is typed: all sent at once, as fast as the browser takes them. */
  const letter = (/** @type {string} */ c) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c });
  const click = (/** @type {any} */ at, text = '') => Promise.all([mouse('mouseMoved', at),
    mouse('mousePressed', at, 1), mouse('mouseReleased', at), ...[...text].map(letter)]);
  /** A place in the words of `id`: `part` of the way in, on the left or the right half of that character. */
  const aim = (/** @type {string} */ id, /** @type {number} */ part, right = false) => evaluate(`(async () => {
    const block = ${node(id)}, host = block.querySelector('p') ?? block.firstElementChild, text = host.firstChild;
    const all = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.data)];
    let n = Math.floor(${part} * all.length);
    while (!all[n].segment.trim()) n++;
    const { index: from, segment } = all[n], range = document.createRange();
    range.setStart(text, from);
    range.setEnd(text, from + segment.length);
    host.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    let r = range.getClientRects()[0];
    scrollBy({ top: r.top - innerHeight / 2, behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    r = range.getClientRects()[0];
    const rtl = getComputedStyle(host).direction === 'rtl', on = ${right} ? 0.75 : 0.25;
    return { at: { x: r.left + r.width * on, y: (r.top + r.bottom) / 2 }, words: text.data,
      place: ${right} === rtl ? from : from + segment.length };
  })()`);
  const state = () => evaluate(`(() => { const box = document.activeElement;
    return { id: box.closest('[data-block-id]')?.dataset.blockId, open: box.localName === 'textarea',
      from: box.selectionStart, to: box.selectionEnd, value: box.value }; })()`);
  const shot = async (/** @type {string} */ name) => {
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (!dir) return;
    await mkdir(dir, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    await writeFile(join(dir, `one-click-${name}.jpg`), Buffer.from(data, 'base64'));
  };
  return { ...tab, paint, mouse, click, aim, state, shot };
}
