// In Chrome with a mouse: what the mark round a chosen block must hold to. It lies over every block. The panel goes low
// after a drag only, and comes back with the chosen block clear of it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { query, until } from '../test-support/look-tab.mjs';
import { editor, node, openPage, options, panel, SHIFT } from '../test-support/mark-page.mjs';

test('the frame and the keyboard’s line lie over blocks that stand high', options, async t => {
  const { evaluate, choose, key, shot, paint } = await openPage(t);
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
  await choose('b1');
  await choose('b2', SHIFT);
  await shot('high-two');
  deepEqual(await over(), [[true, 'none', 1]], 'two by mouse');
  await key('Escape', 'Escape');
  await evaluate(`${editor}.focusBlock('b1')`);
  await key('ArrowDown', 'ArrowDown', SHIFT);
  await paint();
  await shot('high-keyboard');
  deepEqual(await over(), [[true, 'none', 1], [true, 'none', 2]], 'two by keyboard');
});

test('one block with a z of its own, 0 or 1 too, cannot hide the line of the chosen one', options, async t => {
  const { evaluate, choose } = await openPage(t);
  for (const z of [0, 1]) {
    await evaluate(`(() => { const next = structuredClone(${editor}.section);
      for (const frame of Object.values(next.layout.frames)) frame.places.b3.z = ${z};
      ${editor}.section = next; return true; })()`);
    await choose('b2');
    equal(await evaluate("document.querySelectorAll('[data-slot=agility-chosen]').length"), 1, `z ${z}`);
  }
});

test('Shift in the middle of a drag draws no line of its own round the place it left', options, async t => {
  const { evaluate, choose, mouse, paint, send } = await openPage(t);
  await choose('b4');
  const from = await evaluate(`(() => { const r = ${node('b4')}.getBoundingClientRect();
    return { x: r.left + r.width / 3, y: r.top + r.height / 2 }; })()`);
  await mouse('mousePressed', from, 1);
  for (const dy of [12, 60]) await mouse('mouseMoved', { x: from.x, y: from.y + dy }, 1);
  await until(() => evaluate("document.querySelectorAll('[data-slot=agility-ghost]').length"), n => n === 1);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Shift', code: 'ShiftLeft', modifiers: SHIFT });
  await paint();
  deepEqual(await evaluate(`[getComputedStyle(${node('b4')}).outlineStyle,
    getComputedStyle(${node('b4')}).borderTopColor, document.querySelectorAll('[data-slot=agility-place]').length]`),
  ['none', 'rgba(0, 0, 0, 0)', 1]);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft' });
  await mouse('mouseReleased', from);
});

test('a press between the panel’s fields leaves the panel where it is', options, async t => {
  const { evaluate, press, choose, position, details, key, paint } = await openPage(t);
  await choose('b3');
  await details();
  equal(await position(), 'open');
  const field = '.inspector [data-slot=agility-block-inspector] input';
  await evaluate(`${query(field)}.focus(); true`);
  await key('x');
  await evaluate(`${query(field)}.value += ' and air';
    ${query(field)}.dispatchEvent(new Event('input', { bubbles: true })); true`);
  const rev = await evaluate(`${editor}.rev`);
  await press(`document.querySelectorAll('${field}')[1]`, 0, true);
  await until(() => evaluate(`${editor}.rev`), now => now !== rev);
  await paint();
  equal(await position(), 'open', 'after another field');
});

test('a press on the block just dropped brings the panel back, and the block clear of it', options, async t => {
  const { evaluate, choose, drag, position, details, shot, paint } = await openPage(t);
  await choose('b6');
  await details();
  // The block stands right over the panel, and is dropped where the panel was.
  await evaluate(`scrollBy(0, ${node('b6')}.getBoundingClientRect().bottom - ${panel}.getBoundingClientRect().top + 8);
    true`);
  await paint();
  const top = await evaluate(`${panel}.getBoundingClientRect().top`);
  await drag('b6', 800);
  equal(await position(), 'low', 'low after the drop');
  ok(await evaluate(`${node('b6')}.getBoundingClientRect().bottom`) > top, 'where the panel will be');
  await choose('b6', 0, true);
  await shot('panel-back');
  equal(await position(), 'open');
  ok(await evaluate(`${node('b6')}.getBoundingClientRect().bottom <= ${panel}.getBoundingClientRect().top + 1`),
    'the block is clear of the panel');
});

test('the panel stays low through a Space lift', options, async t => {
  const { evaluate, choose, drag, position, details, key, paint } = await openPage(t);
  await choose('b4');
  await details();
  await drag('b4', 'b5');
  equal(await position(), 'low');
  for (const name of [' ', 'ArrowDown', ' ']) await key(name, name === ' ' ? 'Space' : name);
  await until(() => evaluate(`${editor}.readOnly`), locked => !locked);
  equal(await position(), 'low', 'a lift is a move');
});

test('the panel comes back when something in it is wrong', options, async t => {
  const { evaluate, choose, drag, position, details, paint } = await openPage(t);
  await choose('b4');
  await details();
  await drag('b4', 'b5');
  equal(await position(), 'low');
  equal(await evaluate(`(() => { const field = [...${panel}.querySelectorAll('textarea, input')]
    .find(one => one.checkVisibility()); field?.setAttribute('aria-invalid', 'true'); return !!field; })()`), true);
  await paint();
  equal(await position(), 'open');
});

test('beside the canvas, in a wide window, the panel does not change', options, async t => {
  const { send, choose, drag, evaluate, paint } = await openPage(t);
  await send('Emulation.setDeviceMetricsOverride', { width: 1900, height: 900, deviceScaleFactor: 1, mobile: false });
  await paint();
  await choose('b4');
  await drag('b4', 'b5');
  equal(await evaluate(`${panel}.hasAttribute('data-low')`), false);
});
