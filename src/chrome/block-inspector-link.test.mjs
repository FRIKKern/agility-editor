// The Link URL field says what to do about a bad address, and only once the author leaves the field, presses Enter
// or tries Apply: never from the first keystroke. An emptied field says so at once, like every required field.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { LINK_START_ERROR, LINK_TYPO_ERROR, LINK_WWW_ERROR, REQUIRED } from '../core/block-content.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const START = ['javascript:1', ' JaVaScRiPt:1', 'data:text/plain,x', 'ftp://example.test', 'example.test/map'];
const TYPO = ['//example.test', '/\\example.test', 'https://', 'https://user@example.test', '/%0d', ' #map', '#map ',
  '/trail\t', '\n/trail', '/map\nfoo', '/a b', '/a\u0001', '/a\u0085', '/a ', '/a​'];
const WWW = ['www.our-bakery.example/hours', ' WWW.example.test'];
const FIX = 'Fix the marked field before applying.';

function mount(t) {
  const { window } = new JSDOM();
  const { document, KeyboardEvent, Event, MouseEvent } = window;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const action = { id: 'a1', type: 'action', label: 'Trail map', href: '#map' };
  const calls = [];
  const { panel, sync } = createBlockInspector(document, { onPatch: (patch) => { calls.push(patch); } });
  document.body.append(panel);
  const outside = document.body.appendChild(document.createElement('div'));
  outside.tabIndex = -1;
  const input = /** @type {HTMLTextAreaElement} */ (panel.querySelector('[data-block-type=action] [name=href]'));
  const field = input.closest('ui-field');
  const error = /** @type {HTMLElement} */ (field.querySelector('ui-field-error'));
  const status = panel.querySelector('[data-slot=agility-block-errors]');
  const apply = panel.querySelector('[aria-label=Apply] [data-slot=button]');
  const shown = () => [error.hidden ? '' : error.textContent, field.hasAttribute('invalid'),
    input.hasAttribute('data-invalid'), status.textContent];
  return {
    action, calls, input, outside, sync,
    /** The error the author sees, or '' with nothing marked. */
    assertShown(message = '') {
      assert.deepEqual(shown(), [message, Boolean(message), Boolean(message), message ? FIX : '']);
    },
    disabled: () => apply.hasAttribute('data-disabled'),
    edit(value) {
      input.focus();
      input.value = value;
      input.dispatchEvent(new Event('input'));
    },
    enter: (isComposing = false) => !input.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'Enter', cancelable: true, isComposing })),
    pressApply: () => apply.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })),
  };
}

test('a bad Link URL is marked on Enter, not while typing, and says what to do', (t) => {
  const i = mount(t);
  i.sync({ block: i.action });
  /** @type {[string[], string][]} */
  const cases = [[START, LINK_START_ERROR], [TYPO, LINK_TYPO_ERROR], [WWW, LINK_WWW_ERROR]];
  for (const [list, message] of cases) {
    for (const url of list) {
      i.edit(url);
      assert.equal(i.input.value, url);
      i.assertShown();
      assert.ok(i.disabled(), url);
      assert.equal(i.enter(), true);
      i.assertShown(message);
      assert.deepEqual(i.calls, []);
      // Back to the stored link: nothing to mark, and the next slip waits again.
      i.edit('#map');
      i.assertShown();
    }
  }
  i.edit('');
  i.assertShown(REQUIRED.href);
  i.edit('w');
  i.assertShown();
});

test('leaving the field or pressing Apply marks it; the mark follows edits until the address is right', (t) => {
  const i = mount(t);
  i.sync({ block: i.action });
  i.edit('www.our-bakery.example/hours');
  i.assertShown();
  i.outside.focus();
  i.assertShown(LINK_WWW_ERROR);
  i.edit('our-bakery.example/hours');
  i.assertShown(LINK_START_ERROR);
  i.edit('');
  i.assertShown(REQUIRED.href);
  i.edit('https://our-bakery.example/hours');
  i.assertShown();
  assert.ok(!i.disabled());
  i.edit('https://our bakery');
  i.assertShown();
  assert.equal(i.pressApply(), false, 'Apply keeps focus in the field');
  i.assertShown(LINK_TYPO_ERROR);
  assert.deepEqual(i.calls, []);
});

test('valid Link URLs apply on Enter; composing or read-only Enter does nothing', (t) => {
  const i = mount(t);
  i.sync({ block: i.action });
  i.edit('/map');
  assert.equal(i.enter(true), false);
  i.sync({ block: i.action, readOnly: true });
  assert.equal(i.enter(), false);
  assert.deepEqual(i.calls, []);
  i.sync({ block: i.action });
  for (const url of ['/map', '#trail', 'http://example.test', 'https://example.test/a%20b', 'mailto:a@example.test',
    'tel:+47-123-45-678']) {
    i.edit(url);
    i.assertShown();
    assert.ok(!i.disabled());
    assert.equal(i.enter(), true);
    assert.equal(i.input.value, url);
    assert.deepEqual(i.calls.at(-1), { op: 'patch-block', id: 'a1', set: { href: url } });
  }
});
