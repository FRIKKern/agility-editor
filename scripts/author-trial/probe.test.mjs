// What a tap and a double-click meet, event by event. Nothing is mended here: it only tells.
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';
const LOG = `(() => { const c = () => document.querySelector('[data-slot=agility-canvas]'); window.trace = [];
  const name = (el) => { const b = el?.closest?.('[data-block-id]'); return (b ? b.dataset.blockId + ' ' : '') + (el?.localName ?? el) + (el?.dataset?.slot ? '.' + el.dataset.slot : ''); };
  const state = () => ({ open: [...document.querySelectorAll('[data-slot=agility-text]')].map(name), focus: name(document.activeElement), scroll: Math.round(scrollY),
    kept: document.documentElement.style.getPropertyValue('--kept'), writing: document.documentElement.hasAttribute('data-writing'),
    tops: [...document.querySelectorAll('bp-agility [data-block-id]')].map((b) => b.dataset.blockId + ':' + Math.round(b.getBoundingClientRect().top)).join(' '),
    canvas: Math.round(c().getBoundingClientRect().top), ro: document.querySelector('bp-agility').readOnly });
  for (const type of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'focusin', 'focusout']) addEventListener(type, (e) =>
    trace.push(JSON.stringify({ t: Math.round(performance.now()), type, detail: e.detail, by: e.pointerType, at: [Math.round(e.clientX), Math.round(e.clientY)], target: name(e.target), under: name(document.elementFromPoint(e.clientX || 0, e.clientY || 0)), prevented: e.defaultPrevented, ...state() })), true);
  window.now = state; return JSON.stringify(state()); })()`;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const tell = async (evaluate, what) => { console.log(`PROBE ${what} NOW ${await evaluate('JSON.stringify(now())')}`); for (const line of await evaluate('trace.splice(0)')) console.log(`PROBE ${what} ${line}`); };

test('a double-click on the last text at 1440', { timeout: 60000 }, async (t) => {
  const { evaluate, send } = await openEditor(t, 1440, 'light', ({ blocks, layout: { frames } }) => {
    blocks.push({ id: 'last', type: 'paragraph', text: 'The last words of the page.' });
    for (const { places } of [frames.compact, frames.wide]) {
      const rows = Math.max(...Object.values(places).map(({ area }) => area[2])), [, left, , right] = places.p1.area;
      places.last = { area: [rows, left, rows + 1, right] };
    }
  });
  await evaluate(LOG);
  const at = await evaluate(`(() => { const r = document.querySelector('[data-block-id=last] p').getBoundingClientRect(), p = document.querySelector('.inspector').getBoundingClientRect();
    return { x: r.left + 40, y: r.top + 12, window: innerHeight, panel: [p.top, p.bottom], page: document.documentElement.scrollHeight }; })()`);
  console.log('PROBE last', JSON.stringify(at));
  for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount });
  await wait(700); await tell(evaluate, 'last');
});

if (existsSync(new URL('../src/model/new-page.js', import.meta.url))) for (const settle of [false, true]) test(`a tap on Start writing${settle ? ', the page settled first' : ''}`, { timeout: 60000 }, async (t) => {
  const { createNewPage } = await import('../src/model/new-page.js');
  const { devLooks } = await import('../test-support/dev-looks.mjs');
  const tab = await devLooks(t, createNewPage, true), { evaluate, send, still } = tab;
  await tab.open([390, 'compact', 'light', 16], null);
  await wait(500); await evaluate(LOG); await tell(evaluate, 'opened');
  await send('Input.insertText', { text: 'Mine' });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  if (settle) { await still(); await wait(300); }
  const { x, y } = await evaluate(`(() => { const r = document.querySelector('[data-block-id=p1]').getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; })()`);
  console.log('PROBE tap at', x, y, await evaluate('JSON.stringify(now())'));
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(900); await tell(evaluate, `tap settled=${settle}`);
});
