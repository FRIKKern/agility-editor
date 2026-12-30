import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { letterAt, letterInBox } from '../src/canvas/caret-at.js';
import { draw, LEFT, mouse } from '../test-support/drawn-page.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

// Hand-set runs, left to right on each line. Each pair of successive UTF-16 offsets gives one box's
// left and right edges. N1 joins like neighbours, N2 gives the rest the base direction. After wrapping,
// L1 resets trailing spaces and L2 reverses odd runs (and puts embedded Latin back in reading order).
function layout(win, lines) {
  const cells = [];
  lines.forEach((runs, row) => {
    let left = LEFT;
    for (const run of runs) for (let i = 1; i < run.length; i++) {
      const top = row * 20;
      cells.push({ left, right: left + 10, top, bottom: top + 20, a: run[i - 1], b: run[i] });
      left += 10;
    }
  });
  win.Range.prototype.getClientRects = function () {
    return cells.filter(({ a, b }) => this.startOffset < Math.max(a, b) && this.endOffset > Math.min(a, b));
  };
  return cells;
}

for (const [words, direction, lines] of [
  ['אב A!?', 'rtl', [[[6, 5, 4], [3, 4], [3, 2, 1, 0]]]],
  ['Ab א!?', 'ltr', [[[0, 1, 2, 3], [4, 3], [4, 5, 6]]]],
  ['!?אA', 'rtl', [[[3, 4], [3, 2, 1, 0]]]],
  ['!?Aא', 'ltr', [[[0, 1, 2, 3], [4, 3]]]],
  ['אA! ?ב', 'rtl', [[[6, 5, 4, 3, 2], [1, 2], [1, 0]]]],
  ['Aא! ?B', 'ltr', [[[0, 1], [2, 1], [2, 3, 4, 5, 6]]]],
  ['אA( )B', 'rtl', [[[1, 2, 3, 4, 5, 6], [1, 0]]]],
  ['Aא( )ב', 'ltr', [[[0, 1], [6, 5, 4, 3, 2, 1]]]],
  ['אA!?B', 'rtl', [[[1, 2, 3], [1, 0]], [[3, 4, 5]]]],
  ['Aא!?ב', 'ltr', [[[0, 1], [3, 2, 1]], [[5, 4, 3]]]],
  ['אA!?\nB', 'rtl', [[[4, 3, 2], [1, 2], [1, 0]], [[5, 6]]]],
  ['Aא!?\nב', 'ltr', [[[0, 1], [2, 1], [2, 3, 4]], [[6, 5]]]],
  ['Aא 12', 'ltr', [[[0, 1], [3, 4, 5], [3, 2, 1]]]],
  ['אA 12!?', 'rtl', [[[7, 6, 5], [1, 2, 3, 4, 5], [1, 0]]]],
  ['Aא12!?ב', 'ltr', [[[0, 1], [7, 6, 5, 4], [2, 3, 4], [2, 1]]]],
  ['א12.34%', 'rtl', [[[1, 2, 3, 4, 5, 6, 7], [1, 0]]]],
  ['א$12', 'rtl', [[[1, 2, 3, 4], [1, 0]]]],
  ['אב!?', 'rtl', [[[4, 3, 2, 1, 0]]]],
  ['Ab!?', 'ltr', [[[0, 1, 2, 3, 4]]]],
  ['A😀e\u0301!', 'ltr', [[[0, 1, 3, 5, 6]]]],
]) test(`both edges in ${JSON.stringify(words)}`, t => {
  const { window } = new JSDOM('<p dir="auto"></p><textarea dir="auto"></textarea>');
  t.after(() => window.close());
  const host = window.document.querySelector('p'), box = window.document.querySelector('textarea');
  host.textContent = box.value = words;
  window.getComputedStyle = node => {
    equal(node.dir, 'auto');
    return { direction };
  };
  const cells = layout(window, lines);
  equal(cells.reduce((n, { a, b }) => n + Math.abs(a - b), 0), words.replaceAll('\n', '').length);
  for (const [at, node] of [[letterAt, host], [letterInBox, box]]) {
    deepEqual(cells.map(({ left, top }) => [at(node, left + 2, top + 5), at(node, left + 8, top + 5)]),
      cells.map(({ a, b }) => [a, b]), at.name);
  }
});

for (const [words, direction, first] of [
  ['אA  B', 'rtl', [[4, 3, 2], [1, 2], [1, 0]]],
  ['Aא  ב', 'ltr', [[0, 1], [2, 1], [2, 3, 4]]],
]) test(`spaces at a soft wrap return to ${direction}`, t => {
  const { window } = new JSDOM('<p></p>');
  t.after(() => window.close());
  const host = window.document.querySelector('p');
  host.style.direction = direction;
  host.textContent = words;
  const rtl = direction === 'rtl';
  layout(window, [first, [rtl ? [4, 5] : [5, 4]]]);
  // The outermost edge is clamped before the spaces so the caret stays on the first line.
  deepEqual([2, 8, 12, 18].map(x => letterAt(host, LEFT + (rtl ? 0 : 20) + x, 5)), [2, 3, 3, 2]);
});

for (const [type, field, conflict] of [
  ['paragraph', 'text', false], ['heading', 'heading', false], ['figure', 'caption', false],
  ['paragraph', 'text', true],
]) test(`${type}: writing between the signs, ${conflict ? 'another save first' : 'Undo and Redo'}`, async t => {
  const section = initialPage().sections[0];
  const picture = type === 'figure' ? { src: 'https://a.example/boat.png', alt: 'Boat' } : {};
  section.blocks[0] = { id: 'h1', type, [field]: 'אב A!?', ...picture };
  const me = await own(t, [], { section });
  const canvas = me.editor.querySelector('[data-slot=agility-canvas]');
  const { getComputedStyle } = view;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  layout(view, [[[6, 5, 4], [3, 4], [3, 2, 1, 0]]]);
  const host = canvas.querySelector('[data-block-id=h1] :is(p,h2,figcaption)');
  equal(host.dir, 'auto');
  await mouse(view, quiet).click(host, { x: LEFT + 10, y: 5 });
  deepEqual(me.caret(), ['h1', 'אב A!?', 5, 5]);
  await me.type('X');
  await me.key('Escape');
  equal(me.waiting(), 1);
  const stored = () => me.stored().blocks[0][field];
  if (conflict) me.elsewhere(page => { page.section.blocks[0].text = 'Other'; });
  await me.settle();
  equal(me.editor.section.blocks[0][field], 'אב A!X?');
  if (conflict) {
    equal(me.editor.getAttribute('draft-unsaved'), 'conflict');
    equal(stored(), 'Other');
    return;
  }
  equal(stored(), 'אב A!X?');
  me.undo();
  await me.settle();
  equal(stored(), 'אב A!?');
  me.redo();
  await me.settle();
  equal(stored(), 'אב A!X?');
});
