// Wide needs 48em in the canvas's own text: 768 px at 16 px text, 1536 px at 32 px. Large text, whether the browser's
// text size or a page style set it, gets Compact before its words break inside the wide frame's narrow columns.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitCap, frameAt } from '../chrome/canvas-fit.js';
import { BpAgility } from './embed-harness.mjs';

/** A node whose computed text size is `fontSize`. */
const textNode = (fontSize) => /** @type {Element} */ (/** @type {unknown} */ ({
  ownerDocument: { defaultView: { getComputedStyle: () => ({ fontSize }) } },
}));

test('Wide from 48em in the canvas text: 768 px at 16 px, 1536 px at 32 px', () => {
  const usual = textNode('16px'), large = textNode('32px');
  const cases = /** @type {[Element | undefined, number, string][]} */ ([[usual, 767, 'compact'],
    [usual, 768, 'wide'], [large, 768, 'compact'], [large, 1440, 'compact'], [large, 1535, 'compact'],
    [large, 1536, 'wide'], [undefined, 768, 'wide'], [textNode(''), 767, 'compact']]);
  for (const [node, width, frame] of cases) assert.equal(frameAt(width, node), frame, `${width} px`);
  assert.equal(fitCap(1280, usual), '', 'a Wide canvas shows 1:1');
  assert.match(fitCap(1280, large), /^calc\(100% /, 'a Compact one at large text fits the window');
});

test('an embed at 32 px text stays Compact at 1440 px and turns Wide at 1536 px', () => {
  const el = new BpAgility();
  const box = { width: 1440 };
  /** @type {(() => void)[]} */ const observers = [];
  Object.assign(el, { getBoundingClientRect: () => ({ ...box }) });
  Object.assign(el.ownerDocument.defaultView, {
    getComputedStyle: () => ({ fontSize: '32px' }),
    ResizeObserver: class { constructor(cb) { observers.push(cb); } observe() {} disconnect() {} },
  });
  el.ownerDocument.body.append(el);
  el.connectedCallback();
  assert.equal(el.frame, 'compact');
  box.width = 1536;
  for (const cb of observers) cb();
  assert.equal(el.frame, 'wide');
});
