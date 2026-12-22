// In Chrome with a mouse: what the mark round a chosen block must hold to. It lies over every block. The handles stand
// on the block's own lines, and take no press while they aren't seen or that is meant for a neighbour. The panel goes
// low after a drag only, and comes back with the chosen block clear of it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const text = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
const blocks = Array.from({ length: 12 }, (_, i) => ({ id: 'b' + i, ...i === 3
  ? { type: 'heading', level: 2, heading: 'Warm water' } : { type: 'paragraph', text: text.repeat(1 + i % 3) },
wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const editor = query('bp-agility'), SHIFT = 8;
const node = id => query(`[data-slot=agility-canvas] [data-block-id=${id}]`), panel = query('.inspector');
const options = { timeout: 90000, skip: !findChrome() };

async function openPage(t, list = blocks) {
  const tab = await lookTab(t, list, undefined, { mouse: true }), { send, evaluate } = tab;
  await tab.view(1440, 'light', 900);
  await tab.open('/', `${editor}?.readOnly === false && !!${editor}.section`, 'light');
  const mouse = (type, at, buttons = 0) => send('Input.dispatchMouseEvent',
    { type, ...at, buttons, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) });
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
    const from = await spot(id), end = typeof to === 'number' ? { y: to } : await spot(to), rev = await evaluate(`${editor}.rev`);
    await mouse('mouseMoved', from);
    await mouse('mousePressed', from, 1);
    await mouse('mouseMoved', { x: from.x, y: from.y + 12 }, 1);
    await mouse('mouseMoved', { x: from.x, y: end.y }, 1);
    await until(() => evaluate("document.querySelectorAll('[data-slot=agility-ghost]').length"), n => n === 1);
    await mouse('mouseReleased', { x: from.x, y: end.y });
    await until(() => evaluate(`${editor}.readOnly === false && ${editor}.rev !== '${rev}'`), Boolean);
    await paint();
  };
  const position = () => evaluate(`getComputedStyle(${panel}).position`);
  return { ...tab, mouse, press, away, paint, shot, drag, position };
}

test('the frame and the keyboard’s line lie over blocks that stand high', options, async t => {
  const { evaluate, press, key, shot, paint } = await openPage(t);
  await evaluate(`(() => { const next = structuredClone(${editor}.section);
    for (const frame of Object.values(next.layout.frames)) for (const [i, id] of ['b1', 'b2', 'b3'].entries())
      frame.places[id].z = i + 2;
    ${editor}.section = next; return true; })()`);
  /** The lines over the page, and the highest number a block has. */
  const over = () => evaluate(`(() => {
    const high = el => Number(getComputedStyle(el).zIndex) || 0;
    const blocks = Math.max(...[...document.querySelectorAll('[data-slot=agility-block]')].map(high));
    return [...document.querySelectorAll('[data-slot=agility-chosen]')].map(el => [high(el) > blocks,
      getComputedStyle(el).pointerEvents, getComputedStyle(el).outlineStyle === 'solid' ? 2 : 1]); })()`);
  await press(node('b1'));
  await press(node('b2'), SHIFT);
  await shot('high-two');
  deepEqual(await over(), [[true, 'none', 1]], 'two by mouse');
  await key('Escape', 'Escape');
  await evaluate(`${editor}.focusBlock('b1')`);
  await key('ArrowDown', 'ArrowDown', SHIFT);
  await paint();
  await shot('high-keyboard');
  deepEqual(await over(), [[true, 'none', 1], [true, 'none', 2]], 'two by keyboard');
});

test('the two lower handles stand on the lower line, or are not there on a block under 48 px', options, async t => {
  const { evaluate, press, paint } = await openPage(t);
  const found = {};
  for (const height of [47, 47.9, 48, 48.1, 49]) {
    await evaluate(`Object.assign(${node('b4')}.style, { height: '${height}px', padding: 0 }); true`);
    await press(node('b4'));
    await paint();
    found[height] = await evaluate(`(() => { const block = ${node('b4')}, b = block.getBoundingClientRect();
      return [...block.querySelectorAll('[data-resize]')].filter(h => h.checkVisibility({ visibilityProperty: true,
        opacityProperty: true })).map(h => { const r = h.getBoundingClientRect(), y = (r.top + r.bottom) / 2;
        return h.dataset.resize === 'e' ? ['e', y > b.top && y < b.bottom]
          : [h.dataset.resize, Math.abs(y - b.bottom) < 2]; }); })()`);
    await evaluate(`${editor}.select([]); true`);
  }
  const one = [['e', true]], all = [['e', true], ['s', true], ['se', true]];
  deepEqual(found, { 47: one, 47.9: one, 48: all, 48.1: all, 49: all });
});

test('a handle takes no press while it is not seen, and none meant for the block below', options, async t => {
  const { evaluate, press, away } = await openPage(t);
  const at = (where, dy) => evaluate(`(() => { const r = ${node('b4')}.getBoundingClientRect();
    const hit = document.elementFromPoint(${where}, r.bottom + ${dy});
    return hit?.closest('[data-resize]') ? 'handle' : hit?.closest('[data-block-id]')?.dataset.blockId ?? 'none';
  })()`);
  await press(node('b4'));
  await away();
  for (const where of ['r.left + r.width / 2', 'r.right - 4']) {
    for (const dy of [-12, -2]) equal(await at(where, dy), 'b4', `away, ${dy} px from the line`);
  }
  await press(node('b4'));
  equal(await at('r.left + r.width / 2', -12), 'handle', 'with the mouse over the block');
  for (const dy of [6, 9, 12]) ok(await at('r.left + r.width / 2', dy) !== 'handle', `${dy} px below the line`);
});

test('a press between the panel’s fields leaves the panel where it is', options, async t => {
  const { evaluate, press, position, key, paint } = await openPage(t);
  await press(node('b3'));
  equal(await position(), 'sticky');
  const field = '.inspector [data-slot=agility-block-inspector] input';
  await evaluate(`${query(field)}.focus(); true`);
  await key('x');
  await evaluate(`${query(field)}.value += ' and air';
    ${query(field)}.dispatchEvent(new Event('input', { bubbles: true })); true`);
  const rev = await evaluate(`${editor}.rev`);
  await press(`document.querySelectorAll('${field}')[1]`, 0, true);
  await until(() => evaluate(`${editor}.rev`), now => now !== rev);
  await paint();
  equal(await position(), 'sticky', 'after another field');
});

test('a press on the block just dropped brings the panel back, and the block clear of it', options, async t => {
  const { evaluate, press, drag, position, shot, paint } = await openPage(t);
  await press(node('b6'));
  // The block stands right over the panel, and is dropped where the panel was.
  await evaluate(`scrollBy(0, ${node('b6')}.getBoundingClientRect().bottom - ${panel}.getBoundingClientRect().top + 8);
    true`);
  await paint();
  const top = await evaluate(`${panel}.getBoundingClientRect().top`);
  await drag('b6', 800);
  equal(await position(), 'static', 'low after the drop');
  ok(await evaluate(`${node('b6')}.getBoundingClientRect().bottom`) > top, 'where the panel will be');
  await press(node('b6'), 0, true);
  await shot('panel-back');
  equal(await position(), 'sticky');
  ok(await evaluate(`${node('b6')}.getBoundingClientRect().bottom <= ${panel}.getBoundingClientRect().top + 1`),
    'the block is clear of the panel');
});

test('the panel stays low through a Space lift', options, async t => {
  const { evaluate, press, drag, position, key, paint } = await openPage(t);
  await press(node('b4'));
  await drag('b4', 'b5');
  equal(await position(), 'static');
  for (const name of [' ', 'ArrowDown', ' ']) await key(name, name === ' ' ? 'Space' : name);
  await until(() => evaluate(`${editor}.readOnly`), locked => !locked);
  equal(await position(), 'static', 'a lift is a move');
});

test('the panel comes back when something in it is wrong', options, async t => {
  const { evaluate, press, drag, position, paint } = await openPage(t);
  await press(node('b4'));
  await drag('b4', 'b5');
  equal(await position(), 'static');
  equal(await evaluate(`(() => { const field = [...${panel}.querySelectorAll('textarea, input')]
    .find(one => one.checkVisibility()); field?.setAttribute('aria-invalid', 'true'); return !!field; })()`), true);
  await paint();
  equal(await position(), 'sticky');
});

test('beside the canvas, in a wide window, the panel does not change', options, async t => {
  const { send, press, drag, evaluate, paint } = await openPage(t);
  await send('Emulation.setDeviceMetricsOverride', { width: 1900, height: 900, deviceScaleFactor: 1, mobile: false });
  await paint();
  await press(node('b4'));
  await drag('b4', 'b5');
  equal(await evaluate(`${panel}.style.position`), '');
});
