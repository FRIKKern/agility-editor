// Frame options and lines are read as own data once per call within a budget, with built-ins taken at load: a page
// that plants prototype members or replaces built-ins later changes no glyph, width or row.
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiFrameChrome, selectBorderCharset } from './tui-chrome.js';

test('hostile proxies are refused as data with fresh errors, and no coercion runs', () => {
  const trap = new Error('trap');
  const throwing = (/** @type {object} */ target) => new Proxy(target, {
    getOwnPropertyDescriptor() { throw trap; }, getPrototypeOf() { throw trap; }, get() { throw trap; },
  });
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  /** @param {() => unknown} run @param {RegExp} words */
  const refused = (run, words) => assert.throws(run, (error) => error !== trap && error instanceof TypeError
    && words.test(/** @type {Error} */ (error).message));
  refused(() => selectBorderCharset(throwing({})), /data record/u);
  refused(() => renderTuiFrameChrome([], new Proxy({}, { getOwnPropertyDescriptor() { throw trap; } })),
    /unicode must be a data property/u);
  refused(() => renderTuiFrameChrome(throwing([]), { cols: 6 }), /length must be a data property/u);
  refused(() => renderTuiFrameChrome(proxy, { cols: 6 }), /frame lines must be an array/u);
  const coerced = /** @type {any} */ ({
    [Symbol.toPrimitive]() { throw trap; }, valueOf() { throw trap; }, toString() { throw trap; },
  });
  assert.throws(() => renderTuiFrameChrome([], { cols: coerced }), RangeError);
  refused(() => renderTuiFrameChrome([], { status: coerced }), /status must be a string/u);
  refused(() => renderTuiFrameChrome([coerced]), /frame line 0 must be a string/u);
});

test('a list past 65535 lines is refused before any line is read', () => {
  let reads = 0;
  const long = new Proxy([], {
    getOwnPropertyDescriptor(object, key) {
      if (key === 'length') return { value: 65536, writable: true, enumerable: false, configurable: false };
      reads++;
      return { value: 'x', writable: true, enumerable: true, configurable: true };
    },
  });
  assert.throws(() => renderTuiFrameChrome(long, { cols: 6 }), /valid array length/u);
  assert.equal(reads, 0);
  const most = Array(65535).fill('');
  assert.equal(renderTuiFrameChrome(most, { cols: 4 }).split('\n').length, 65537);
});
