// The canvas's fit: at large text the author may still choose the Wide layout, and a text size changed while the
// editor is open re-picks the frame.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasFit } from './canvas-fit.js';

/** An editor and a canvas whose text size is `text.size`, with a ResizeObserver the test calls. */
function room(size = '16px') {
  const text = { size };
  /** @type {((entries: []) => void)[]} */ const observers = [];
  const view = {
    getComputedStyle: () => ({ fontSize: text.size }),
    ResizeObserver: class {
      /** @param {(entries: []) => void} cb */ constructor(cb) { observers.push(cb); }
      observe() {} disconnect() {}
    },
  };
  const node = () => ({ ownerDocument: { defaultView: view }, hidden: false, dataset: { viewport: '1440' },
    style: { setProperty() {} }, getBoundingClientRect: () => ({ width: 1440 }) });
  const [editor, canvas, preview] = [node(), node(), node()];
  preview.hidden = true;
  const resize = () => { for (const cb of observers) cb([]); };
  return { text, resize, nodes: /** @type {HTMLElement[]} */ (/** @type {unknown} */ ([editor, canvas, preview])) };
}

test('at large text a choice of Wide shows it at a Wide width, never at a Compact one', () => {
  const { nodes: [editor, ...nodes] } = room('32px');
  const fit = canvasFit(editor, nodes, () => {});
  assert.equal(fit.offered, false, 'offered at 200 % text');
  assert.deepEqual([375, 768, 1440].map(fit.frame), ['compact', 'compact', 'compact']);
  fit.wide = true;
  assert.equal(fit.offered, true);
  assert.deepEqual([375, 430, 768, 1280, 1440].map(fit.frame), ['compact', 'compact', 'wide', 'wide', 'wide']);
  assert.equal(fit.cap(1440), '', 'the chosen Wide shows 1:1 and may scroll sideways');
  assert.match(fit.cap(375), /^calc\(100% /);
});

test('at the usual text size the choice is not offered and the frames are as before', () => {
  const { nodes: [editor, ...nodes] } = room('16px');
  const fit = canvasFit(editor, nodes, () => {});
  assert.equal(fit.offered, undefined);
  assert.deepEqual([375, 430, 768, 1280, 1440].map(fit.frame), ['compact', 'compact', 'wide', 'wide', 'wide']);
});

test('a text size changed while the editor is open calls for a new frame, once', () => {
  const { text, resize, nodes: [editor, ...nodes] } = room('16px');
  let calls = 0;
  const fit = canvasFit(editor, nodes, () => { calls++; });
  resize();
  assert.equal(calls, 0, 'nothing changed');
  text.size = '32px';
  resize();
  assert.equal(calls, 1, 'the text doubled');
  assert.equal(fit.frame(1440), 'compact');
  resize();
  assert.equal(calls, 1, 'the same text again');
  text.size = '16px';
  resize();
  assert.equal(calls, 2, 'back to the usual size');
  assert.equal(fit.frame(1440), 'wide');
});

test('a change in the editor width says so, once per width, and nothing else does', () => {
  const { text, resize, nodes: [editor, ...nodes] } = room('16px');
  Object.assign(editor, { clientWidth: 1440 });
  /** @type {boolean[]} */ const calls = [];
  canvasFit(editor, nodes, (resized) => { calls.push(resized); });
  resize();
  Object.assign(editor, { clientWidth: 390 });
  resize();
  resize();
  text.size = '32px';
  resize();
  assert.deepEqual(calls, [true, false], 'the window narrowed, then only the text changed');
});
