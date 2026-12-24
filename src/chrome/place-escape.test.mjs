// Escape in Layout: the numbers typed go, unlike words in the block's own fields. The block's own place comes back
// with no error, Apply layout is dimmed as before, and focus goes back to the block.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountPlaceFields } from './block-inspector-place.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('Escape in Layout puts the block\'s own place back, errors gone, before focus goes to the block', (t) => {
  const { window } = new JSDOM();
  const { document, Event, KeyboardEvent } = window;
  t.after(() => window.close());
  /** @type {string[]} */ const focused = [];
  const applied = [];
  const editor = Object.assign(document.createElement('bp-agility'), {
    section: createM1Page(), selected: ['h1'], frame: 'wide', fields: [],
    apply: (/** @type {unknown} */ ops) => applied.push(ops),
    focusBlock: (/** @type {string} */ id) => focused.push(id),
  });
  const panel = document.createElement('section');
  const actions = panel.appendChild(document.createElement('div'));
  actions.dataset.slot = 'agility-block-actions';
  document.body.append(panel);
  mountPlaceFields(document, /** @type {any} */ (editor), panel, () => false);
  wireInspectorKeyboard(/** @type {any} */ (editor), panel, () => true, () => true);

  const input = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (panel.querySelector(`[name=${name}]`));
  const shown = () => [...panel.querySelectorAll('ui-field-error')].filter((error) => !error.hidden)
    .map((error) => error.textContent);
  const apply = /** @type {Element} */ (panel.querySelector('ui-button[aria-label="Apply layout"]'));
  const row = input('row').value, colSpan = input('colSpan').value;
  assert.equal(row, '1');
  assert.equal(apply.hasAttribute('disabled'), true, 'Apply layout starts dimmed');

  input('row').value = '0';
  input('row').dispatchEvent(new Event('input', { bubbles: true }));
  input('colSpan').value = '99';
  input('colSpan').dispatchEvent(new Event('input', { bubbles: true }));
  assert.deepEqual(shown(), ['Enter a whole row number of 1 or more.', 'Enter a whole column span from 1 to 24.']);

  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  input('colSpan').dispatchEvent(escape);
  assert.deepEqual([input('row').value, input('colSpan').value], [row, colSpan], 'the block\'s own place is back');
  assert.deepEqual(shown(), [], 'no error stays');
  assert.equal(input('row').hasAttribute('data-invalid'), false);
  assert.equal(apply.hasAttribute('disabled'), true, 'Apply layout is dimmed as before');
  assert.deepEqual(focused, ['h1'], 'the same Escape goes back to the block');
  assert.equal(escape.defaultPrevented, true);
  assert.deepEqual(applied, [], 'nothing was applied');

  // Tab from Column span stops on Apply layout, dimmed: Escape there does the same.
  input('colSpan').value = '';
  input('colSpan').dispatchEvent(new Event('input', { bubbles: true }));
  assert.equal(shown().length, 1);
  const onApply = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  /** @type {Element} */ (apply.firstElementChild).dispatchEvent(onApply);
  assert.equal(input('colSpan').value, colSpan);
  assert.deepEqual(shown(), []);
  assert.deepEqual(focused, ['h1', 'h1'], 'Escape on Apply layout goes back to the block too');
});
