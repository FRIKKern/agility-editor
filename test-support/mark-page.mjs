// A page in Chrome with a mouse, for the mark round a chosen block (scripts/dev-chosen-hold.test.mjs and
// dev-chosen-handles.test.mjs). AGILITY_EVIDENCE_DIR keeps pictures.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findChrome } from '../scripts/lib/chrome.mjs';
import { OPEN_DETAILS } from './details.mjs';
import { lookTab, query, until } from './look-tab.mjs';

export const text = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
export const blocks = Array.from({ length: 12 }, (_, i) => ({ id: 'b' + i, ...i === 3
  ? { type: 'heading', level: 2, heading: 'Warm water' } : { type: 'paragraph', text: text.repeat(1 + i % 3) },
wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
export const editor = query('bp-agility'), SHIFT = 8;
export const node = id => query(`[data-slot=agility-canvas] [data-block-id=${id}]`);
export const panel = query('.inspector');
export const options = { timeout: 90000, skip: !findChrome() };

/** `scrollbars`: in a Chrome that draws them (look-tab.mjs). */
export async function openPage(t, list = blocks, width = 1440, edit = undefined, scrollbars = false) {
  const tab = await lookTab(t, list, undefined, { mouse: true, scrollbars }), { send, evaluate } = tab;
  if (edit) await tab.seed(list, edit);
  await tab.view(width, 'light', 900);
  await tab.open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
  // A move with the button held says so, as a real mouse's does: else Chrome takes the button for let go, and the
  // canvas loses the pointer in the middle of a drag.
  const mouse = (type, at, buttons = 0) => send('Input.dispatchMouseEvent', { type, ...at, buttons,
    button: type !== 'mouseMoved' || buttons ? 'left' : 'none',
    ...(type === 'mouseMoved' ? {} : { clickCount: at.clickCount ?? 1 }) });
  const paint = () => evaluate('new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))'
    + '.then(() => true)');
  const press = async (find, modifiers = 0, still = false) => {
    if (!still) await evaluate(`${find}.scrollIntoView({ block: 'center' }); true`);
    await paint();
    const at = await evaluate(`(() => { const r = ${find}.getBoundingClientRect();
      return { x: r.left + r.width / 3, y: r.top + Math.min(r.height / 2, 60) }; })()`);
    await mouse('mouseMoved', { ...at, modifiers });
    await mouse('mousePressed', { ...at, modifiers }, 1);
    await mouse('mouseReleased', { ...at, modifiers });
    await paint();
  };
  /** Chooses a block by its handle, which comes when the mouse is over it: a click in its words writes there. */
  const choose = async (id, modifiers = 0, still = false) => {
    if (!still) await evaluate(`${node(id)}.scrollIntoView({ block: 'center' }); true`);
    await paint();
    const at = part => evaluate(`(() => { const r = ${part}.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const over = await at(node(id));
    await mouse('mouseMoved', { x: over.x + 1, y: over.y });
    await mouse('mouseMoved', over);
    const grip = await at(`${node(id)}.querySelector('[data-grip]')`);
    await mouse('mouseMoved', { ...grip, modifiers });
    await mouse('mousePressed', { ...grip, modifiers }, 1);
    await mouse('mouseReleased', { ...grip, modifiers });
    await paint();
  };
  const away = async () => { await mouse('mouseMoved', { x: 3, y: 3 }); await paint(); };
  const shot = async name => {
    if (!process.env.AGILITY_EVIDENCE_DIR) return;
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    await writeFile(join(process.env.AGILITY_EVIDENCE_DIR, `hold-${name}.jpg`), Buffer.from(data, 'base64'));
  };
  /** Drags a block to where another one is, or to a height in the window, and waits for the save. */
  const drag = async (id, to) => {
    const spot = one => evaluate(`(() => { const r = ${node(one)}.getBoundingClientRect();
      return { x: r.left + r.width / 3, y: r.top + r.height / 2 }; })()`);
    const from = await spot(id), end = typeof to === 'number' ? { y: to } : await spot(to);
    const rev = await evaluate(`${editor}.rev`);
    await mouse('mouseMoved', from);
    await mouse('mousePressed', from, 1);
    await mouse('mouseMoved', { x: from.x, y: from.y + 12 }, 1);
    await mouse('mouseMoved', { x: from.x, y: end.y }, 1);
    await until(() => evaluate("document.querySelectorAll('[data-slot=agility-ghost]').length"), n => n === 1);
    await mouse('mouseReleased', { x: from.x, y: end.y });
    await until(() => evaluate(`${editor}.readOnly === false && ${editor}.rev !== '${rev}'`), Boolean);
    await paint();
  };
  /** The panel: its form open, down at its line for a drag, or closed. */
  const position = () => evaluate(`(at => at.hasAttribute('data-low') ? 'low' : at.hasAttribute('data-open') ? 'open'
    : 'closed')(${panel})`);
  const details = async () => { await evaluate(OPEN_DETAILS); await paint(); };
  return { ...tab, mouse, press, choose, away, paint, shot, drag, position, details };
}
