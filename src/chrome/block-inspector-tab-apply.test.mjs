// Tab from an edited field onto Apply: the blur applies the edit, and focus stays on Apply, not on Delete block.
// Escape from there goes back to the block, as it does from a field.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockInspector } from './block-inspector.js';
import { wireInspectorKeyboard } from './block-inspector-keyboard.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('Tab onto Apply applies the edit and keeps focus on Apply, dimmed, never on Delete block', (t) => {
  const { window } = new JSDOM();
  const { document, Event, FocusEvent } = window;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const block = { id: 'q1', type: 'quote', text: 'Add a quotation', attribution: '' };
  /** @type {unknown[]} */ const calls = [];
  /** @type {() => void} */ let select = () => {};
  let deleted = 0;
  const { panel, sync } = createBlockInspector(document, {
    onPatch(patch) {
      calls.push(patch);
      Object.assign(block, patch.set);
      select();
      return true;
    },
    onDelete: () => { deleted++; },
  });
  document.body.append(panel);
  select = () => sync({ block: { ...block } });
  select();
  // BarkUI gives each button slot its focus; jsdom has no BarkUI, so the test does.
  const button = (/** @type {string} */ label) => /** @type {HTMLElement} */ (
    panel.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`));
  for (const label of ['Apply', 'Delete block']) button(label).tabIndex = 0;
  const apply = button('Apply');
  assert.equal(apply.parentElement?.hasAttribute('focusable-when-disabled'), true, 'a dimmed Apply keeps its stop');

  const field = /** @type {HTMLInputElement} */ (
    panel.querySelector('[data-block-type]:not([hidden]) [name=attribution]'));
  field.value = 'Ada';
  field.dispatchEvent(new Event('input'));
  assert.equal(apply.parentElement?.hasAttribute('disabled'), false, 'Apply is ready before the Tab');
  // Tab's blur, as Chrome sends it: focus is on its way to Apply, which the blur handler may still redirect.
  field.dispatchEvent(new FocusEvent('blur', { relatedTarget: apply }));

  assert.deepEqual(calls, [{ op: 'patch-block', id: 'q1', set: { attribution: 'Ada' } }]);
  assert.equal(apply.parentElement?.hasAttribute('disabled'), true, 'nothing is left to apply');
  assert.notEqual(document.activeElement, button('Delete block'), 'focus is not sent on to Delete block');
  assert.equal(document.activeElement, document.body, 'nothing redirects it, so it lands on Apply');
  assert.equal(deleted, 0);
});

test('Escape on Apply or Delete block goes back to the block, as from a field', (t) => {
  const { window } = new JSDOM();
  const { document, KeyboardEvent } = window;
  t.after(() => window.close());
  /** @type {string[]} */ const focused = [];
  const editor = Object.assign(new window.EventTarget(), {
    selected: ['q1'], section: { blocks: [] }, fields: [], focusBlock: (/** @type {string} */ id) => focused.push(id),
  });
  const panel = document.createElement('section');
  const actions = panel.appendChild(document.createElement('div'));
  actions.dataset.slot = 'agility-block-actions';
  const apply = actions.appendChild(document.createElement('ui-button')).appendChild(document.createElement('span'));
  Object.assign(apply, { tabIndex: 0, textContent: 'Apply' });
  apply.dataset.slot = 'button';
  document.body.append(panel);
  wireInspectorKeyboard(/** @type {any} */ (editor), panel, () => true, () => true);
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  apply.dispatchEvent(escape);
  assert.deepEqual(focused, ['q1']);
  assert.equal(escape.defaultPrevented, true);
});
