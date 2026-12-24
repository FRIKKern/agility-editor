// An app that is asked about each step (`accept`) and takes its time, with an article in it, and somebody who writes on
// before it has answered (test/late-letters*.test.mjs).
import { asks, quiet, view } from './held-saves.mjs';

export { quiet, view };
export const later = (ms = 8) => new Promise((done) => { setTimeout(done, ms); });
const WORDS = [['h1', 'Draft'], ['p1', 'Another paragraph']].map(([id, text]) => ({ id, type: 'paragraph', text }));

/** Only the first is placed, so that the app may delete the others. @param {any[]} blocks */
const article = (blocks) => ({ type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
  compactOrder: 'article', relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 24, ref: true, places: { [blocks[0].id]: { area: [1, 5, 2, 21] } } } } } });

/** @param {any} t @param {any[]} [blocks] */
export async function slow(t, blocks = WORDS) {
  const me = await asks(t), { editor } = me, canvas = editor.querySelector('[data-slot=agility-canvas]');
  editor.section = article(blocks);
  await quiet();
  const event = (/** @type {string} */ type) => { me.box().dispatchEvent(new view.Event(type, { bubbles: true })); };
  return { ...me, canvas, event,
    texts: () => editor.section.blocks.map((/** @type {any} */ at) => at.text ?? at.heading ?? at.caption),
    /** The texts that are open. */
    boxes: () => [...canvas.querySelectorAll('[data-slot=agility-text]')].map(({ value }) => value),
    said: () => [...view.document.querySelectorAll('[role=status], [role=alert]')].map((at) => at.textContent)
      .join(' '),
    /** Every answer the app owes, and what comes of them. */
    async all(ms = 8) { for (let i = 0; i < 8; i++) { await me.answer(); await later(ms); } },
    /** A key as a browser takes it. */
    async press(/** @type {string} */ key, how = {}) {
      const box = me.box(), ev = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how });
      if (box.dispatchEvent(ev) && box === me.box()) {
        if ([...key].length === 1) await me.type(key);
        else if (key === 'Backspace' && box.localName === 'textarea' && box.selectionEnd) {
          const { selectionStart: from, selectionEnd: to } = box;
          box.setRangeText('', from === to ? from - 1 : from, to, 'end');
          event('input');
        }
      }
      await quiet();
      return ev;
    } };
}
