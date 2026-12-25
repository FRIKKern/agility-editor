// The Link URL field says what to do about a bad address, and only once the author leaves the field, presses Enter
// or tries Apply: never from the first keystroke. An emptied field says so at once, like every required field.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { LINK_START_ERROR, LINK_TYPO_ERROR, LINK_WWW_ERROR, REQUIRED } from '../core/block-content.js';
import { createBlockInspector } from './block-inspector.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const START = ['javascript:1', ' JaVaScRiPt:1', 'data:text/plain,x', 'ftp://example.test', 'map', 'about.html',
  '../x', 'a b.example', 'user:pass@market.example'];
const TYPO = ['//example.test', '/\\example.test', 'https://', 'https://user@example.test', '/%0d', ' #map', '#map ',
  '/trail\t', '\n/trail', '/map\nfoo', '/a b', '/a\u0001', '/a\u0085', '/a ', '/a​'];
const WWW = ['www.our bakery.example/hours', ' WWW.example'];
const FIX = 'Fix the marked field before applying.';

function mount(t, answer = () => undefined, type = 'action', name = 'href') {
  const { window } = new JSDOM();
  const { document, KeyboardEvent, Event, MouseEvent } = window;
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const action = { id: 'a1', type: 'action', label: 'Trail map', href: '#map' };
  /** @type {any[]} */ const calls = [], seen = [];
  const { panel, sync } = createBlockInspector(document, { onPatch: (patch) => {
    seen.push(input.value);
    calls.push(patch);
    return answer();
  } });
  document.body.append(panel);
  const outside = document.body.appendChild(document.createElement('div'));
  outside.tabIndex = -1;
  const input = /** @type {HTMLTextAreaElement} */ (panel.querySelector(`[data-block-type=${type}] [name=${name}]`));
  const field = input.closest('ui-field');
  const error = /** @type {HTMLElement} */ (field.querySelector('ui-field-error'));
  const status = panel.querySelector('[data-slot=agility-block-errors]');
  const apply = panel.querySelector('[aria-label=Apply] [data-slot=button]');
  const shown = () => [error.hidden ? '' : error.textContent, field.hasAttribute('invalid'),
    input.hasAttribute('data-invalid'), status.textContent];
  return {
    action, calls, seen, input, outside, sync,
    note: field.querySelector('[data-slot=agility-address-note]'),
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
    clickApply: () => apply.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
    pressOutside: () => outside.dispatchEvent(new Event('pointerdown', { bubbles: true })),
    release: () => outside.dispatchEvent(new Event('pointerup', { bubbles: true })),
    compose: (/** @type {'start' | 'end'} */ when) => input.dispatchEvent(new Event(`composition${when}`)),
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
  i.edit('www.our bakery.example/hours');
  i.assertShown();
  i.outside.focus();
  i.assertShown(LINK_WWW_ERROR);
  i.edit('our bakery.example/hours');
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

// Two tests above used to hold "Start the address with https://" for example.test/map and www.our-bakery.example/hours.
const TYPED = 'market.example/map', ADDRESS = 'https://market.example/map';
const ADDED = `Added https:// to the start: ${ADDRESS}`;
const PATCH = { op: 'patch-block', id: 'a1', set: { href: ADDRESS } };
/** @type {[string, (i: ReturnType<typeof mount>) => unknown][]} */
const WAYS = [
  ['Enter', (i) => i.enter()],
  ['leaving the field', (i) => i.outside.focus()],
  ['a press on Apply', (i) => { i.pressApply(); i.clickApply(); }],
  ['a press on another block', (i) => {
    i.pressOutside();
    i.sync({ block: { id: 'h1', type: 'heading', heading: 'Welcome', level: 1 } });
  }],
];
for (const [name, go] of WAYS) {
  test(`${name} puts https:// in the box, says so, then stores it as one edit`, (t) => {
    const i = mount(t);
    i.sync({ block: i.action });
    assert.deepEqual([i.note.textContent, i.note.getAttribute('role')], ['', 'status']);
    i.edit(TYPED);
    assert.deepEqual([i.input.value, i.note.textContent], [TYPED, ''], 'nothing changes while typing');
    i.seen.length = 0;
    go(i);
    assert.deepEqual(i.calls, [PATCH]);
    assert.deepEqual(i.seen, [ADDRESS], 'the box shows the address before it is stored');
    if (name !== 'a press on another block') assert.deepEqual([i.input.value, i.note.textContent], [ADDRESS, ADDED]);
    i.assertShown();
  });
}

test('the note goes when the box holds something else, and a stored address is never touched', (t) => {
  const i = mount(t);
  i.sync({ block: i.action });
  i.edit(TYPED);
  i.enter();
  i.edit(`${ADDRESS}s`);
  assert.equal(i.note.textContent, '');
  i.edit(TYPED);
  i.enter();
  assert.equal(i.note.textContent, ADDED);
  i.sync({ block: { ...i.action, href: ADDRESS } });
  assert.deepEqual([i.input.value, i.note.textContent], [ADDRESS, ADDED], 'stored');
  i.sync({ block: i.action });
  assert.deepEqual([i.input.value, i.note.textContent], ['#map', ''], 'Undo');
  const old = { ...i.action, id: 'a2', href: TYPED };
  i.sync({ block: old });
  i.calls.length = 0;
  i.input.focus();
  i.pressOutside();
  i.outside.focus();
  assert.deepEqual([i.input.value, i.calls.length], [TYPED, 0], 'stored that way before, and not typed now');
});

test('words typed in one block never stand for another block that was stored like that', (t) => {
  const i = mount(t);
  i.sync({ block: i.action });
  i.edit(TYPED);
  i.edit('#map'); // and taken back
  i.sync({ block: { ...i.action, id: 'a2', href: TYPED } });
  i.calls.length = 0;
  i.pressApply();
  i.outside.focus();
  assert.deepEqual([i.input.value, i.note.textContent, i.calls.length], [TYPED, '', 0]);
});

test('a refused or waiting edit keeps the completed address in the box', (t) => {
  const i = mount(t, () => false);
  i.sync({ block: i.action });
  i.edit(TYPED);
  i.enter();
  assert.deepEqual([i.input.value, i.note.textContent, i.disabled()], [ADDRESS, ADDED, false]);
});

test('during a press the note waits, so the pressed button stays under the pointer', async (t) => {
  const i = mount(t);
  i.sync({ block: i.action });
  i.edit(TYPED);
  i.pressOutside();
  i.outside.focus();
  assert.deepEqual([i.input.value, i.note.textContent, i.calls], [ADDRESS, '', [PATCH]]);
  i.release();
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(i.note.textContent, ADDED);
});

test('an address is not completed while its letters are being composed, or in a read-only box', (t) => {
  const i = mount(t);
  i.sync({ block: i.action });
  i.compose('start');
  i.edit(TYPED);
  i.pressOutside();
  i.pressApply();
  assert.equal(i.input.value, TYPED);
  i.compose('end');
  i.sync({ block: i.action, readOnly: true });
  i.input.value = TYPED;
  i.pressApply();
  assert.equal(i.input.value, TYPED);
  assert.deepEqual(i.calls, []);
});

test('an email address gets mailto:, and the note names it', (t) => {
  const i = mount(t), mail = 'mailto:kontakt@firma.no';
  i.sync({ block: i.action });
  i.edit('kontakt@firma.no');
  i.enter();
  assert.deepEqual([i.input.value, i.note.textContent], [mail, `Added mailto: to the start: ${mail}`]);
  assert.deepEqual(i.calls, [{ op: 'patch-block', id: 'a1', set: { href: mail } }]);
  i.assertShown();
});

test('Image URL follows the same rule', (t) => {
  const i = mount(t, undefined, 'figure', 'src');
  i.sync({ block: { id: 'img', type: 'figure', src: '/media/a.png', alt: 'A shape' } });
  i.edit('market.example/shape.png');
  i.enter();
  assert.equal(i.input.value, 'https://market.example/shape.png');
  assert.equal(i.note.textContent, 'Added https:// to the start: https://market.example/shape.png');
  // A new picture may take the old description away too (block-inspector-image.js): that is still one edit.
  assert.deepEqual(i.calls.map(({ id, set }) => [id, set.src]), [['img', 'https://market.example/shape.png']]);
  i.edit('shape.png');
  i.enter();
  assert.deepEqual([i.input.value, i.calls.length], ['shape.png', 1]);
  i.edit('kontakt@firma.no');
  i.enter();
  assert.deepEqual([i.input.value, i.note.textContent, i.calls.length], ['kontakt@firma.no', '', 1], 'no email here');
});
