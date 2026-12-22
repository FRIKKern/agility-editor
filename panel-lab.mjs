import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { blocks } from './text-owner-author.mjs';
import { both } from './text-owner-saving.mjs';

const PRESSES = 120;
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800"/></svg>';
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
async function pictures(delay) {
  let n = 0;
  const server = createServer((_, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
      res.end(PICTURE);
    }, delay === 'mix' ? (n++ * 7) % 45 : delay);
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', () => done(undefined)); });
  return { src: `http://127.0.0.1:${server.address().port}/picture.svg`,
    close() { server.closeAllConnections(); server.close(); } };
}
const [h1, p1, p2] = blocks();
const q = (label) => `document.querySelector('ui-button[aria-label="${label}"] [data-slot=button]')`;
const LEAD = q('Lead paragraph'), STOP = q('Stop filling this block'), ADD = q('Add field and fill this block');
const make = (step, delay) => both(`press ${step} ${delay}`, async (a) => {
  const host = await pictures(delay === 'own' ? 0 : delay), BUTTON = step === 'lead' ? LEAD : STOP;
  const began = Date.now();
  try {
    await a.server.elsewhere((section) => {
      section.blocks.find(({ id }) => id === 'photo').src = delay === 'own' ? '/favicon.svg' : host.src;
    });
    await a.reload();
    await a.pressOn(a.block('p1'));
    await a.rest(300);
    await a.evaluate(`addEventListener('pointerdown', ({ target }) => {
      window.landed = ${BUTTON}?.contains(target) ? '' : target.outerHTML.split('>')[0].slice(0, 80) + '>'; }, true)`);
    const see = (scroll = false) => a.evaluate(`(() => { const el = ${BUTTON};
      if (${scroll}) el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top,
        inside: r.top >= 0 && r.bottom <= innerHeight, focused: document.activeElement === el }; })()`);
    const click = async ({ x, y }) => {
      for (const type of ['mousePressed', 'mouseReleased'])
        await a.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      return a.evaluate('window.landed');
    };
    const undo = async () => { await a.evaluate(`${a.button('Undo')}.click()`); return a.evaluate(SAVED); };
    const add = async () => {
      for (const [label, text] of [['Field name', 'summary'], ['Field title', 'Summary']]) {
        await a.evaluate(`(() => { const el = document.querySelector('input[aria-label="${label}"]'); el.focus(); el.select(); })()`);
        await a.send('Input.insertText', { text });
      }
      const spot = await a.evaluate(`(() => { const el = ${ADD}; el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await click(spot);
      return a.evaluate(SAVED);
    };
    let beside = 0, unsaved = 0, moved = 0, outside = 0, first = '';
    const landed = {};
    if (step !== 'lead') await add();
    let at = await see(true);
    for (let i = 0; i < PRESSES; i++) {
      const now = await see();
      moved = Math.max(moved, Math.round(Math.abs(now.top - at.top)));
      if (!now.inside) outside++;
      if (step === 'add') at = now;
      const on = await click(at);
      if (on) {
        beside++; landed[on] = (landed[on] ?? 0) + 1;
        first ||= JSON.stringify({ i, now, at });
        await a.pressOn(a.block('p1'));
        at = await see(true);
        if (step === 'add') await click(at);
        else continue;
      }
      if (!await a.evaluate(SAVED)) unsaved++;
      if (step === 'stop') await undo();
      if (step === 'add') { await undo(); await undo(); await add(); }
    }
    console.log('SAW', JSON.stringify({ step, delay, at: a.at, ms: Date.now() - began, beside, outside, unsaved, moved, landed, first }));
    return { why: beside ? ['beside'] : [] };
  } catch (e) { console.log('SAW', JSON.stringify({ step, delay, at: a.at, error: String(e).slice(0, 300) })); throw e; }
  finally { host.close(); }
}, { blocks: [h1, p1, { id: 'photo', type: 'figure', alt: 'A dark square' }, p2] });
export const PANEL = ['stop', 'add'].flatMap((step) => [0, 12, 'mix'].flatMap((d) => make(step, d)))
  .concat(make('lead', 0), make('stop', 'own')[0], make('add', 'own')[0]);
