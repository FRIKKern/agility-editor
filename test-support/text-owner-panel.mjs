// The author works in a panel under the canvas, and the page is saved after each step (docs/TEXT-OWNER.md). What
// they work in stays under the pointer: each press is made where the button was before the save.
import { createServer } from 'node:http';
import { blocks } from './text-owner-author.mjs';
import { both } from './text-owner-saving.mjs';

const PRESSES = 120, BUTTON = `document.querySelector('ui-button[aria-label="Lead paragraph"] [data-slot=button]')`;
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">'
  + '<rect width="800" height="800"/></svg>';
/** Until the step just taken is saved. The app waits a moment before it saves, unless its Save is pressed. */
const SAVED = `new Promise((done) => {
  const editor = document.querySelector('bp-agility'), save = document.querySelector('#save');
  const status = document.querySelector('#status'), end = performance.now() + 6000;
  save?.click();
  const look = () => {
    if (save ? status.dataset.state === 'saved' : !editor.readOnly) return done(true);
    if (performance.now() > end) return done(false);
    requestAnimationFrame(look);
  };
  look();
})`;
const TOP = `${BUTTON}.getBoundingClientRect().top`;

/** Serves a picture whose size nobody stored, a little late, and never from memory, as a slow picture host does. */
async function pictures() {
  const server = createServer((_, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
      res.end(PICTURE);
    }, 40);
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { src: `http://127.0.0.1:${port}/picture.svg`,
    close() { server.closeAllConnections(); server.close(); } };
}

const [h1, p1, p2] = blocks();
export const PANEL = both('a press on a panel control right after a save', async (a) => {
  const host = await pictures();
  try {
    await a.server.elsewhere((section) => {
      section.blocks.find((/** @type {any} */ { id }) => id === 'photo').src = host.src;
    });
    await a.reload();
    await a.pressOn(a.block('p1'));
    await a.rest(300);
    await a.evaluate(`addEventListener('pointerdown', ({ target }) => {
      window.landed = ${BUTTON}.contains(target) ? '' : target.outerHTML.split('>')[0].slice(0, 80) + '>';
    }, true)`);
    /** Brings the button to the middle of the window, as an author does who has lost it. */
    const find = () => a.evaluate(`(() => { const el = ${BUTTON}; el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top }; })()`);
    let at = await find(), beside = 0, unsaved = 0, moved = 0;
    /** @type {Record<string, number>} */ const landed = {};
    for (let i = 0; i < PRESSES; i++) {
      moved = Math.max(moved, Math.round(Math.abs(await a.evaluate(TOP) - at.top)));
      for (const type of ['mousePressed', 'mouseReleased']) {
        await a.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
      }
      const on = await a.evaluate('window.landed');
      if (on) {
        beside++;
        landed[on] = (landed[on] ?? 0) + 1;
        await a.pressOn(a.block('p1')); // What was pressed instead may have chosen another block.
        at = await find();
      } else if (!await a.evaluate(SAVED)) unsaved++;
    }
    const why = [];
    if (beside) why.push('presses land beside the button');
    if (unsaved) why.push('a step is not saved');
    return { why, presses: PRESSES, beside, landed, unsaved, moved };
  } finally { host.close(); }
}, { blocks: [h1, p1, { id: 'photo', type: 'figure', alt: 'A dark square' }, p2] });
