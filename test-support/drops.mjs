// Ten drops on a page with a tall picture, by a real mouse: where the dashed box stood when the mouse was let go, and
// where the block landed. Rows with a picture are many times taller than the others.
import { setTimeout as sleep } from 'node:timers/promises';
import { waiter } from '../scripts/lib/keyboard-journey.mjs';

export const GHOST = '[data-slot=agility-ghost]', CANVAS = '[data-slot=agility-canvas]';
const TALL = '/favicon.svg', PHOTO = '/media/start-shape.png';
const picture = (/** @type {string} */ id, /** @type {string} */ src) =>
  ({ id, type: 'figure', src, alt: `Picture ${id}` });

/** The page, free in both layouts: the tall picture is wider than the text, so nothing is an article's one column.
 * `article` keeps it stored as an article, as a page is that began as one.
 * @param {any} section */
export function rowsOfEveryHeight(section, article = false) {
  const at = (/** @type {Record<string, number[]>} */ areas) =>
    Object.fromEntries(Object.entries(areas).map(([id, area]) => [id, { area }]));
  section.blocks = [
    { id: 'title', type: 'heading', level: 1, heading: 'A quiet day' },
    { id: 'lead', type: 'paragraph', text: 'Rent a boat for an hour.' },
    picture('tall', TALL), picture('red', PHOTO), picture('blue', PHOTO),
    { id: 'note', type: 'paragraph', text: 'We open when the ice is gone.' },
    { id: 'last', type: 'paragraph', text: 'Closed on Mondays.' },
  ];
  if (!article) {
    delete section.layout.article;
    delete section.layout.compactOrder;
  }
  section.layout.frames.wide.places = at({ title: [1, 5, 3, 15], lead: [3, 5, 4, 13], tall: [4, 5, 7, 25],
    red: [7, 5, 8, 11], blue: [8, 5, 9, 11], note: [9, 5, 10, 11], last: [10, 5, 11, 11] });
  section.layout.frames.compact = { cols: 8, pin: { by: 'owner', reason: 'Placed by hand.' }, places: at({
    title: [1, 1, 3, 5], lead: [3, 1, 4, 5], tall: [4, 1, 7, 9], red: [7, 1, 8, 4], blue: [8, 1, 9, 4],
    note: [9, 1, 10, 4], last: [10, 1, 11, 4] }) };
}

/** Which block is carried, which block's top it is held at, and at which side of it. `below` is under it. */
export const DROPS = /** @type {const} */ ([
  ['blue', 'red', 'beside'], ['red', 'blue', 'beside'], ['note', 'red', 'beside'], ['last', 'blue', 'beside'],
  ['blue', 'lead', 'beside'], ['last', 'title', 'beside'], ['lead', 'red', 'beside'], ['title', 'note', 'beside'],
  ['red', 'last', 'below'], ['lead', 'tall', 'below'],
]);

/** @param {any} tab @param {string} url the dev server's */
export function dropper({ send, evaluate }, url) {
  const wait = waiter(evaluate), draftUrl = new URL('/api/draft', url);
  const draft = () => fetch(draftUrl).then((res) => res.json());
  /** Opens the page as it was, with `change` made to it, or another section.
   * @param {any} [change] a section, or what to do with this one */
  async function open(width, height = 3600, font = 16, article = false, change = undefined) {
    // The last page's steps are not this one's: a line about them would push the canvas down.
    await evaluate('try { sessionStorage.clear(); } catch {}');
    await send('Page.navigate', { url: 'about:blank' });
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.setFontSizes', { fontSizes: { standard: font } });
    const page = await draft();
    rowsOfEveryHeight(page.section, article);
    if (typeof change === 'function') change(page.section);
    else if (change) page.section = change;
    const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify(page) });
    if (put.status !== 200) throw new Error(await put.text());
    await send('Page.navigate', { url });
    await wait(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
      && document.querySelectorAll('${CANVAS} img').length > 1
      && [...document.querySelectorAll('${CANVAS} img')].every((img) => img.naturalWidth)`);
    await evaluate('document.fonts.ready.then(() => true)');
  }
  const box = (/** @type {string} */ selector) => evaluate(`(() => { const el = document.querySelector('${selector}');
    if (!el) return null; const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, scroll: scrollY }; })()`);
  const block = (/** @type {string} */ id) => box(`[data-block-id=${id}]`);
  /** The place right beside block `id`, or right under it, a gap away.
   * @param {string} id @param {string} [side] */
  async function next(id, side = 'beside') {
    const { x, y, w, h } = await block(id), [across, down] = await evaluate(`(() => {
      const css = getComputedStyle(document.querySelector('${CANVAS}'));
      return [parseFloat(css.columnGap), parseFloat(css.rowGap)]; })()`);
    return side === 'below' ? { x, y: y + h + down, down } : { x: x + w + across, y, down };
  }
  const mouse = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, buttons = 0,
    modifiers = 0) => send('Input.dispatchMouseEvent', { type, x, y, buttons, modifiers,
    button: buttons || type === 'mouseReleased' ? 'left' : 'none', clickCount: 1 });
  /** Carries `id`, with all of `chosen`, until its top left corner stands at `to`, and says where the dashed box is
   * then. `modifiers` are held from the press on.
   * @param {string} id @param {{ x: number, y: number }} to */
  async function carry(id, to, { during = async () => {}, chosen = [id], modifiers = 0 } = {}) {
    await evaluate(`document.querySelector('bp-agility').select(${JSON.stringify(chosen)})`);
    await sleep(60);
    const from = await block(id), grab = { x: 24, y: Math.min(14, from.h / 2) };
    const start = { x: from.x + grab.x, y: from.y + grab.y }, end = { x: to.x + grab.x, y: to.y + grab.y };
    await mouse('mouseMoved', start.x, start.y);
    await mouse('mousePressed', start.x, start.y, 1, modifiers);
    for (let i = 1; i <= 12; i++) {
      await mouse('mouseMoved', start.x + (end.x - start.x) * i / 12, start.y + (end.y - start.y) * i / 12, 1,
        modifiers);
      await during();
    }
    // Of several moves in one frame only the first is drawn at once, and the newest on the next.
    await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() =>
      requestAnimationFrame(() => done(true)))))`);
    return { from, shown: await box(GHOST), let: () => mouse('mouseReleased', end.x, end.y, 0, modifiers) };
  }
  /** One drop: how far the block landed from the dashed box, on the page and in the window.
   * @param {string} id @param {string} at @param {string} side */
  async function drop(id, at, side) {
    const to = await next(at, side), rev = await evaluate(`document.querySelector('bp-agility').rev`);
    const held = await carry(id, to);
    await held.let();
    await wait(`!document.querySelector('${GHOST}')`);
    await sleep(150);
    await wait(`document.querySelector('bp-agility').readOnly === false`);
    await sleep(150);
    const landed = await block(id), now = await block(at), { shown } = held;
    const saved = await evaluate(`document.querySelector('bp-agility').rev`) !== rev;
    const note = await evaluate(`document.querySelector('[data-slot=agility-key-note]')?.textContent ?? ''`);
    return { id, at, side, saved, shown, landed, note,
      page: shown && Math.round(landed.y + landed.scroll - shown.y - shown.scroll),
      window: shown && Math.round(landed.y - shown.y), across: shown && Math.round(landed.x - shown.x),
      // Beside: the two tops are level. Below: it starts a gap under the other.
      off: Math.round(side === 'below' ? landed.y - now.y - now.h - to.down : landed.y - now.y),
      area: (await evaluate(`(() => { const e = document.querySelector('bp-agility');
        return JSON.stringify([e.section.layout.frames[e.frame].places['${id}'].area,
          e.section.layout.frames[e.frame].places['${at}'].area]); })()`)) };
  }
  return { open, box, block, next, carry, drop, mouse, wait, draft };
}
