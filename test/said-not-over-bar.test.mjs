// Zoomed in, what the bar says doesn't lie over the bar's own buttons when the other edge of what the author sees is
// free. In an app the bar doesn't stay at the top as the page scrolls, so it isn't one of the things the line stands
// under. The boxes are made up (test-support/zoomed-page.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { box, page, REST } from '../test-support/zoomed-page.mjs';

/** What a phone does for a field with 14 px text: 341.25 × 738.5 px are seen. The words are 366 px wide, from 12 to
 * 378, and in two lines of 20 px where the line is lifted. The bar's buttons are 44 px
 * high, and the place is in the row under them. */
const SCALE = 8 / 7, TOP = 8, FOOT = 738.5 - 40 - 8;
async function zoomedIn(t, bar) {
  const it = page(t, bar + 46, 366);
  Object.assign(it.it, { left: 12, high: 40, bar: box(bar, 44) });
  it.look(SCALE);
  await pause(REST);
  return it;
}

test('with the bar at the top of what is seen it is at the bottom, and Undo and Redo are free', async (t) => {
  const { say, up, edges } = await zoomedIn(t, 0);
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges()], [true, [FOOT, 8]]);
});

test('with the bar at the bottom, or out of sight, it is at the top', async (t) => {
  for (const bar of [650, -300, 1200]) {
    const { say, up, edges } = await zoomedIn(t, bar);
    await say('Not saved: the server didn’t answer.');
    assert.deepEqual([up(), edges()], [true, [TOP, 8]], `${bar}`);
  }
});

test('the place’s own row, which is empty then, is no button', async (t) => {
  // A phone on its side with the keyboard open: 90 px are seen, and the buttons end at 44.
  const { it, look, say, up, edges } = page(t, 46, 366);
  Object.assign(it, { left: 12, high: 20, bar: box(0, 44) });
  look(SCALE, 0, 0, 90 * SCALE);
  await pause(REST);
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges().map(Math.round)], [true, [90 - 20 - 8, 8]]);
});

test('View, in a wrapper with no box of its own, is one of the buttons, also after a scroll', async (t) => {
  // An app 330 px wide at 2 times: 165 × 150 px are seen. The words are 72 × 20 px, and 118 px under the bar's top.
  const { it, win, eye, look, say, up, edges } = page(t, 0, 72);
  const scrolled = (bar) => Object.assign(it, { at: bar + 118, bar: box(bar, 36, 12, 306),
    view: box(bar + 59, 36, 16, 88) });
  Object.assign(it, { left: 12, high: 20 });
  scrolled(18);
  look(2, 0, 0, 300);
  eye.width = 165;
  await pause(REST);
  await say('Not saved.');
  assert.deepEqual([up(), edges()], [true, [150 - 20 - 8, 12]], 'Undo is at the top');
  scrolled(55);
  win.dispatchEvent(new win.Event('scroll'));
  await pause(REST);
  assert.deepEqual([up(), edges()], [true, [TOP, 12]], 'View is at the bottom now, and the top is free');
});

test('with View at the top of what is seen, and the bottom free, it is at the bottom', async (t) => {
  const { it, say, up, edges } = await zoomedIn(t, -50);
  it.view = box(9, 36, 16, 88);
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges()], [true, [FOOT, 8]]);
});

test('what has no width or no height is not seen, and nothing to keep off', async (t) => {
  for (const none of [box(40, 0, 120, 0), box(20, 0, 0, 300), box(20, 30, 120, 0)]) {
    const { it, say, up, edges } = await zoomedIn(t, -300);
    it.bar = none;
    await say('Not saved: the server didn’t answer.');
    assert.deepEqual([up(), edges()], [true, [TOP, 8]]);
  }
});

test('zoomed out again it is where it would have been, whatever the bar did meanwhile', async (t) => {
  const { it, win, look, say, up, edges } = await zoomedIn(t, 0);
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges()], [true, [FOOT, 8]]);
  Object.assign(it, { at: -300, bar: box(-346, 44) });
  win.dispatchEvent(new win.Event('scroll'));
  await pause(REST);
  look(1);
  await pause(60);
  assert.deepEqual([up(), edges()], [true, [TOP, 12]]);
});

test('the caret goes before the bar, and where neither edge is free of the bar it is still seen', async (t) => {
  const { it, text, say, up, edges, win } = await zoomedIn(t, 0);
  it.caret = 700;
  text.focus();
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges()], [true, [TOP, 8]], 'the caret is at the bottom');
  it.caret = 300;
  win.dispatchEvent(new win.Event('scroll'));
  await pause(REST);
  assert.deepEqual([up(), edges()], [true, [FOOT, 8]], 'and here it is not');
  it.caret = 700;
  win.dispatchEvent(new win.Event('scroll'));
  await pause(REST);
  assert.deepEqual([up(), edges()], [true, [TOP, 8]]);
  text.blur();
  it.bar = box(0, 738);
  win.dispatchEvent(new win.Event('scroll'));
  await pause(REST);
  assert.deepEqual([up(), edges()], [true, [TOP, 8]], 'the bar is at both edges');
});

test('not zoomed in, the bar’s buttons are never measured, and the line is where it was', async (t) => {
  const { it, say, up, edges } = page(t, -300, 366);
  let asked = 0;
  Object.defineProperty(it, 'bar', { get: () => { asked += 1; return box(0, 44); } });
  await say('Not saved: the server didn’t answer.');
  assert.deepEqual([up(), edges(), asked], [true, [TOP, 8], 0]);
});
