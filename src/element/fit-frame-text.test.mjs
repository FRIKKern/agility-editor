// Wide needs 48em in the canvas's own text: 768 px at 16 px text, 1536 px at 32 px. Large text, whether the browser's
// text size or a page style set it, gets Compact before its words break inside the wide frame's narrow columns.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BpAgility } from './embed-harness.mjs';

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
