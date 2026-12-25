import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { rememberDifference } from './surface-parity-return.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('back at a difference that stands behind the row at the window’s top, the page brings it out', () => {
  const { window } = new JSDOM('<h3 tabindex=-1>Differences from Web</h3><ul><li><ui-button><button data-slot=button>'
    + 'Show Lamp</button></ui-button></li></ul>');
  const [heading, list, slot] = ['h3', 'ul', 'button'].map((part) =>
    /** @type {any} */ (window.document.querySelector(part)));
  const difference = /** @type {any} */ ({ message: 'Shown as a text stand-in.' }), at = /** @type {string[]} */ ([]);
  window.getComputedStyle = () => /** @type {any} */ ({ scrollPaddingTop: '57px' });
  slot.scrollIntoView = (/** @type {any} */ { block }) => at.push(block);
  for (const top of [20, 61]) {
    slot.getBoundingClientRect = () => ({ top, bottom: top + 36 });
    rememberDifference({ list, heading }, [{ slot, blockId: 'lamp', difference }], difference)();
    equal(window.document.activeElement, slot);
  }
  deepEqual(at, ['center', 'nearest']);
});
