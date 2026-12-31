// The right column keeps every earlier row occupied, so an accepted Row is also where the heading lands.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { createPlaceInspector } from '../src/chrome/place-inspector.js';
import { STANDALONE_HISTORY } from '../src/history/stack.js';
import { quiet, view } from '../test-support/held-saves.mjs';

const ROW = 'Enter a whole row number from 1 to 10000.';
const SPAN = 'Enter a whole row span from 1 to 10000.';
const BOTH = 'Row and span must fit within 10000 rows.';

async function layout(t, start = 1, span = 1) {
  const original = [start, 1, start + span, 13];
  const section = { id: 's1', type: 'section', blocks: [
    { id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
    { id: 'p1', type: 'paragraph', text: 'Parts' },
  ], layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 24, ref: true, places: {
      h1: { area: original }, p1: { area: [1, 13, 10001, 25] },
    } } } } };
  const host = view.document.createElement('main');
  view.document.body.replaceChildren(host);
  const app = await mountAgilityEditor(host, { section });
  t.after(app.destroy);
  const { editor } = app;
  editor.frame = 'wide';
  editor.focusBlock('h1');
  await quiet();
  const button = label => host.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`);
  button('Layout').click();
  const apply = button('Apply layout');
  const input = name => host.querySelector(`[data-slot=agility-place-inspector] input[name=${name}]`);
  const row = input('row'), size = input('rowSpan');
  const area = () => editor.section.layout.frames.wide.places.h1.area;
  const history = () => editor[STANDALONE_HISTORY]().snapshot(Infinity);
  assert.deepEqual(editor.selected, ['h1']);
  assert.deepEqual(area(), original);
  assert.equal(editor.querySelector('[data-slot=agility-canvas] [data-block-id=h1]').dataset.area, original.join());
  assert.deepEqual([row.valueAsNumber, size.valueAsNumber], [start, span]);
  assert.equal(apply.closest('[hidden]'), null);
  const before = structuredClone(editor.section), rev = editor.rev, requests = [], events = [];
  editor.addEventListener('bp-agility:ops', event => events.push(event.detail));
  editor.accept = ops => new Promise(answer => requests.push({ ops, answer }));

  // The separate Placement panel passes raw places to its caller, without closing empty rows.
  const other = createPlaceInspector(view.document, { onOp() {} });
  other.sync({ section, frame: 'wide', block: section.blocks[0] });

  function untouched() {
    assert.equal(requests.length, 0);
    assert.deepEqual(events, []);
    assert.deepEqual(editor.section, before);
    assert.equal(editor.rev, rev);
    assert.equal(app.dirty, false);
    assert.deepEqual(history(), { undo: [], redo: [] });
  }
  function check(field, words) {
    assert.equal(field.closest('[hidden]'), null);
    const error = field.closest('ui-field').querySelector('ui-field-error');
    assert.equal(error.hidden, !words, field.name);
    assert.equal(field.hasAttribute('data-invalid'), Boolean(words), field.name);
    if (words) assert.equal(error.textContent, words);
  }
  function type(r, n) {
    for (const [field, value] of [[row, r], [size, n]]) {
      field.value = String(value);
      field.dispatchEvent(new view.Event('input', { bubbles: true }));
    }
    assert.deepEqual([row.valueAsNumber, size.valueAsNumber], [r, n]);
  }
  untouched();
  check(row, '');
  check(size, '');
  return {
    async refuse(r, n, rowError, spanError) {
      type(r, n);
      check(row, rowError);
      check(size, spanError);
      assert.ok(apply.hasAttribute('data-disabled'));
      other.panel.querySelector('[name=row]').value = String(r);
      other.panel.querySelector('[name=rowSpan]').value = String(n);
      assert.deepEqual(other.plan()?.area, [r, 1, r + n, 13]);
      apply.click();
      const field = spanError ? size : row;
      field.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await quiet();
      untouched();
    },
    async accept(r, n) {
      type(r, n);
      check(row, '');
      check(size, '');
      assert.equal(apply.hasAttribute('data-disabled'), false);
      apply.click();
      assert.equal(requests.length, 1);
      const [{ ops, answer }] = requests;
      const expected = [r, 1, r + n, 13];
      assert.deepEqual(ops.map(op => [op.id, op.area]), [['h1', expected]]);
      assert.deepEqual(area(), original);
      assert.equal(history().undo.length, 0);
      answer({ rev: 'accepted' });
      await quiet();
      assert.equal(events.length, 1);
      assert.deepEqual(area(), expected);
      assert.equal(history().undo.length, 1);
    },
    /** Changes one number across, and nothing else. */
    async across(name, value, expected) {
      const field = input(name);
      field.value = String(value);
      field.dispatchEvent(new view.Event('input', { bubbles: true }));
      for (const each of [row, size, field]) check(each, '');
      assert.equal(apply.hasAttribute('data-disabled'), false);
      apply.click();
      assert.equal(requests.length, 1);
      const [{ ops, answer }] = requests;
      assert.deepEqual(ops.map(op => [op.id, op.area]), [['h1', expected]]);
      answer({ rev: 'accepted' });
      await quiet();
      assert.deepEqual(area(), expected);
      assert.equal(history().undo.length, 1);
    },
  };
}

test('Layout accepts the last Row and refuses the next before Apply', async t => {
  const page = await layout(t);
  await page.refuse(10001, 1, ROW, '');
  await page.refuse(4294967296, 1, ROW, '');
  await page.accept(10000, 1);
});

test('Row span names its limit before a long walk or an invalid array length', async t => {
  const page = await layout(t);
  for (const n of [10001, 1_000_000, 100_000_000, 4294967296]) await page.refuse(1, n, '', SPAN);
  await page.accept(1, 10000);
});

test('Row and span share the last row, whose exclusive end is line 10001', async t => {
  const page = await layout(t);
  await page.refuse(9999, 3, BOTH, BOTH);
  await page.accept(9999, 2);
});

test('a saved oversize span opens as written, refuses another oversize edit and can shrink', async t => {
  const page = await layout(t, 1, 10002);
  await page.refuse(1, 10001, '', SPAN);
  await page.accept(1, 3);
});

test('a saved Row past the limit is shown and can be moved back', async t => {
  const page = await layout(t, 10002, 1);
  await page.refuse(10001, 1, ROW, '');
  await page.accept(2, 1);
});

test('a saved Row past the limit doesn’t hold Column back', async t => {
  const page = await layout(t, 10001, 1);
  await page.across('col', 2, [10001, 2, 10002, 14]);
});

test('a saved Row span past the limit doesn’t hold Column span back', async t => {
  const page = await layout(t, 1, 10002);
  await page.across('colSpan', 11, [1, 1, 10003, 12]);
});
