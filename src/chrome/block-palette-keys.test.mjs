// Keys in "Filter blocks": Enter adds the first block the filter leaves, and ArrowDown moves focus to its button.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { createMockDoc } from '../../test-support/palette-dom.mjs';
import { createBlockPalette } from './block-palette.js';

function mount({ section = true } = {}) {
  /** @type {any[]} */ const plans = [];
  const doc = /** @type {any} */ (createMockDoc());
  const palette = createBlockPalette(doc, { onInsert: (plan) => plans.push(plan) });
  if (section) palette.sync({ section: createM1Page(), frame: 'wide' });
  const [field, status, ...groups] = /** @type {any} */ (palette.panel).children;
  const input = field.children[1].children[0];
  const slot = (/** @type {string} */ id) => groups.flatMap((group) => group.children.at(-1).children)
    .find((item) => item.dataset.templateId === id).children.at(-1).children[0];
  return {
    doc, plans, status, input, slot,
    /** @param {string} value @param {string} key @param {object} [extra] */
    type(value, key, extra = {}) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key }, extra);
      input.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}

test('Enter in the filter adds the one block it leaves, as pressing its button would', () => {
  const { plans, type } = mount();
  assert.equal(type('quo', 'Enter'), true);
  assert.deepEqual(plans.map(({ label }) => label), ['Inserted Quote']);
});

test('Enter adds the first match in the order the palette shows them', () => {
  const { plans, type } = mount();
  type('text', 'Enter');
  assert.deepEqual(plans.map(({ label }) => label), ['Inserted Heading']);
});

test('Enter and ArrowDown take the block whose name starts with the filter, before one its description matches',
  () => {
    const { doc, plans, slot, type } = mount();
    type('par', 'Enter');
    type('Para ', 'Enter');
    assert.deepEqual(plans.map(({ label }) => label), ['Inserted Paragraph', 'Inserted Paragraph']);
    assert.equal(type('par', 'ArrowDown'), true);
    assert.equal(doc.activeElement, slot('paragraph'));
  });

test('ArrowDown in the filter moves focus to the first match and adds nothing', () => {
  const { doc, plans, slot, type } = mount();
  assert.equal(type('quo', 'ArrowDown'), true);
  assert.equal(doc.activeElement, slot('quote'));
  assert.deepEqual(plans, []);
});

test('with no match, Enter and ArrowDown leave the filter and its words as they are', () => {
  const { doc, plans, status, type } = mount();
  assert.equal(type('zzz', 'Enter'), false);
  assert.equal(type('zzz', 'ArrowDown'), false);
  assert.deepEqual(plans, []);
  assert.equal(doc.activeElement, null);
  assert.equal(status.textContent, 'No block matches that. Clear the filter to see every block.');
});

test('a block that cannot be added is not added by Enter either, and other keys type as usual', () => {
  const closed = mount({ section: false });
  assert.equal(closed.type('quo', 'Enter'), false);
  assert.deepEqual(closed.plans, []);
  assert.equal(closed.status.textContent, 'Select a section to add blocks.');
  const open = mount();
  assert.equal(open.type('quo', 'a'), false);
  assert.equal(open.type('quo', 'Enter', { isComposing: true }), false, 'Enter that ends an IME word is its own');
  assert.deepEqual(open.plans, []);
});
