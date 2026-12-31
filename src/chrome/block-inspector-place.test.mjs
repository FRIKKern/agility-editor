// Row, Column and their spans move and resize the selected block without a drag (WCAG 2.5.7), and each resize
// handle takes presses on 24px square (2.5.8).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { stepName } from '../model/block-said.js';
import { createM1Page } from '../model/m1-page.js';
import { applyOp } from '../ops/place.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const AREA = ['row', 'col', 'rowSpan', 'colSpan'];

function fixture(t) {
  const { window } = new JSDOM('<bp-agility></bp-agility><aside class="inspector"></aside><div class="details"></div>',
    { pretendToBeVisual: true });
  t.after(() => window.close());
  const { document: doc } = window;
  const calls = [];
  const host = doc.querySelector('bp-agility');
  const editor = Object.defineProperties(host, Object.getOwnPropertyDescriptors({
    section: createM1Page(), selected: [],
    get frame() { return host.getAttribute('frame') || 'wide'; },
    get readOnly() { return host.hasAttribute('readonly'); },
    apply(ops, label) {
      calls.push({ ops, label });
      this.section = ops.reduce((section, op) => applyOp(section, op).section, this.section);
      host.dispatchEvent(new window.Event('bp-agility:ops'));
      return true;
    },
    focusBlock: () => true,
    deleteBlock: () => true,
  }));
  const details = doc.querySelector('.details'), inspector = doc.querySelector('.inspector');
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    mountBlockInspector({
      doc, editor, details, inspector, nav: details, getDraft: () => undefined,
      isBusy: () => false, onBusy: () => () => {}, setFields: () => {},
    });
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const panel = /** @type {HTMLElement} */ (inspector.querySelector('[data-slot=agility-place-inspector]'));
  const input = (name) => /** @type {HTMLInputElement} */ (panel.querySelector(`input[name=${name}]`));
  const error = (name) => /** @type {HTMLElement} */ (input(name).closest('ui-field').querySelector('ui-field-error'));
  const disclosure = () => /** @type {HTMLElement} */ (inspector.querySelector('[data-slot=agility-place-disclosure]'));
  const toggle = () => /** @type {HTMLElement} */ (inspector.querySelector('[data-slot=agility-place-toggle] > span'));
  const button = (label) => /** @type {HTMLElement} */ (panel.querySelector(`ui-button[aria-label="${label}"]`));
  return {
    window, editor, inspector, panel, calls, input, error, button, disclosure, toggle,
    open: () => toggle().dispatchEvent(new window.Event('click')),
    select(id) {
      editor.selected = id ? [id] : [];
      editor.dispatchEvent(new window.Event('bp-agility:select'));
    },
    edit(name, value) {
      input(name).value = value;
      input(name).dispatchEvent(new window.Event('input'));
    },
    enter: (name) => input(name).dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' })),
    press: (label) => button(label).querySelector('[data-slot=button]').dispatchEvent(new window.Event('click')),
    shown: () => [...panel.querySelectorAll('ui-field:not([hidden]) input')].map((node) => node.getAttribute('name')),
    status: () => panel.querySelector('[data-slot=agility-place-status]').textContent,
  };
}

test('Layout, a closed disclosure: its fields between the toggle and the Apply row', (t) => {
  const i = fixture(t);
  assert.deepEqual([...i.inspector.children].map((node) => node.getAttribute('data-slot')),
    ['agility-block-inspector'], 'no panel of its own');
  const block = i.inspector.firstElementChild, region = i.disclosure(), toggle = i.toggle();
  const row = block.querySelector(':scope > [data-slot=agility-block-actions]');
  assert.deepEqual([...row.children].slice(0, 2).map((node) => node.getAttribute('aria-label')),
    ['Apply', 'Delete block'], 'Delete block stands last, before its note');
  assert.equal(region.parentElement, block);
  assert.equal(region.previousElementSibling.contains(toggle), true);
  assert.equal(region.nextElementSibling, row);
  assert.equal(toggle.parentElement.hidden, true, 'nothing to place with no block selected');
  i.select('h1');
  assert.equal(toggle.parentElement.hidden, false);
  assert.equal(toggle.textContent, 'Layout');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-controls'), region.id);
  assert.equal(region.hidden, true, 'closed: the sheet keeps its height');
  assert.equal(toggle.parentElement.hasAttribute('disabled'), false);
  i.open();
  assert.equal([toggle.getAttribute('aria-expanded'), region.hidden].join(), 'true,false');
  assert.deepEqual(i.shown(), AREA);
  assert.deepEqual(AREA.map((name) => i.input(name).value), ['1', '2', '3', '10']);
  assert.equal(i.status(), 'Changes the Wide layout');
  assert.equal(i.button('Pin frame').hidden, true);
  assert.equal(i.button('Reset to derived layout').hidden, true);
  assert.equal(i.button('Apply layout').hasAttribute('disabled'), true, 'nothing changed yet');
  i.editor.selected = ['h1', 'p1'];
  i.editor.dispatchEvent(new i.window.Event('bp-agility:select'));
  assert.deepEqual([toggle.parentElement.hidden, region.hidden], [true, true], 'one block at a time');
  i.select('p1');
  assert.equal(region.hidden, false, 'it stays open from block to block');
  i.open();
  assert.equal([toggle.getAttribute('aria-expanded'), region.hidden].join(), 'false,true');
});

test('a typed move and resize apply once each, in the frame being edited, named as a drag', async (t) => {
  const i = fixture(t);
  i.select('h1');
  const name = stepName(i.editor.section.blocks[0]);
  i.edit('col', '4');
  i.press('Apply layout');
  assert.deepEqual(i.calls, [{ ops: [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 4, 4, 14] }],
    label: `Moved ${name}` }]);
  assert.equal(i.input('col').value, '4', 'the fields show where it landed');
  i.edit('colSpan', '6');
  i.enter('colSpan');
  assert.deepEqual(i.calls[1].ops[0].area, [1, 4, 4, 10]);
  assert.equal(i.calls[1].label, `Resized ${name}`);
  i.editor.setAttribute('frame', 'compact');
  await new Promise((done) => setTimeout(done));
  assert.equal(i.status(), 'Changes the Compact layout');
  assert.deepEqual(AREA.map((key) => i.input(key).value), ['1', '1', '2', '8']);
  i.edit('row', '14');
  i.edit('colSpan', '4');
  i.press('Apply layout');
  // As a drag's drop does, the rows the move left empty close once it lands clear: the heading lands under the action.
  // (Row 4 lands on the paragraph, so those rows stay: closing them would carry it back up, polish window 78.)
  const [moved, ...closed] = i.calls[2].ops;
  assert.equal(i.calls[2].label, `Moved and resized ${name}`);
  assert.deepEqual([moved.frame, moved.id, moved.area], ['compact', 'h1', [12, 1, 14, 5]]);
  assert.deepEqual(closed.map(({ id, area }) => [id, area]), [['p1', [1, 1, 4, 9]], ['img', [4, 1, 10, 9]],
    ['a1', [10, 1, 12, 9]]]);
  assert.deepEqual(i.editor.section.layout.frames.wide.places.h1.area, [1, 4, 4, 10], 'Wide is left as it was');
});

test('an empty or out-of-range value says the field’s own words and applies nothing', (t) => {
  const i = fixture(t);
  i.select('h1');
  const cases = [
    ['row', '', 'row', 'Enter a whole row number of 1 or more.'],
    ['col', '30', 'col', 'Enter a whole column number from 1 to 24.'],
    ['colSpan', '24', 'colSpan', 'Column and span must fit within 24 columns.'],
    ['rowSpan', '0', 'rowSpan', 'Enter a whole row span of 1 or more.'],
  ];
  for (const [name, value, shown, words] of cases) {
    i.edit(name, value);
    assert.equal(i.error(shown).hidden, false, `${name} = ${value}`);
    assert.equal(i.error(shown).textContent, words);
    assert.equal(i.input(shown).hasAttribute('data-invalid'), true);
    assert.equal(i.button('Apply layout').hasAttribute('disabled'), true);
    i.press('Apply layout');
    i.enter(name);
    assert.deepEqual(i.calls, [], 'never clamped and applied');
    i.edit(name, i.input(name).defaultValue || String({ row: 1, col: 2, rowSpan: 3, colSpan: 10 }[name]));
  }
  i.editor.setAttribute('readonly', '');
  i.select('h1');
  assert.ok(AREA.every((name) => i.input(name).readOnly), 'locked with the editor');
});

test('each resize handle takes presses on 24px square', (t) => {
  const { window } = new JSDOM('<div data-slot="agility-canvas"></div>');
  t.after(() => window.close());
  globalThis.CSS ??= /** @type {any} */ ({ escape: (/** @type {string} */ s) => s });
  const canvas = /** @type {HTMLElement} */ (window.document.querySelector('div'));
  renderCanvas(canvas, createM1Page(), 'wide', { selected: ['h1'], lifted: null });
  const handles = [...canvas.querySelectorAll('[data-block-id=h1] > [data-resize]')];
  assert.deepEqual(handles.map((handle) => handle.getAttribute('data-resize')), ['e', 's', 'se']);
  for (const handle of handles) {
    const [hit, ...rest] = handle.children;
    assert.equal(rest.length, 0);
    const { position, inset } = /** @type {HTMLElement} */ (hit).style;
    assert.equal(position, 'absolute');
    // From the handle's 7px inside (9px less its 1px border each side). The handle stands half over the block's line.
    const [t0, r0, b0, l0] = inset.split(' ').map((v) => -parseFloat(v)), edge = handle.getAttribute('data-resize');
    assert.deepEqual([7 + l0 + r0, 7 + t0 + b0], [24, 24]);
    if (edge !== 's') assert.equal(r0, edge === 'e' ? -4 : -3, 'no further right than the line');
    if (edge !== 'e') assert.equal(b0, -3, 'no further down than the line');
    assert.equal(hit.textContent, '');
  }
});
