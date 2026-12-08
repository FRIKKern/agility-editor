import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createKeyReader, createTestApp } from 'tui';
import { createEditor } from './app.js';
import { localBindings } from './bindings.js';
import { demoOptions, demoSection } from './demo.js';
import { bindingField } from './project.js';

function setup(columns = 160, rows = 48, options = {}) {
  const editor = createEditor(demoSection, { ...demoOptions, ...options });
  const app = createTestApp({ ...editor, columns, rows });
  return {
    app, keys: editor.keys, snapshot: editor.snapshot,
    click(/** @type {string} */ label) {
      const p = app.find(label);
      assert.ok(p, label);
      app.click(p.x, p.y);
    },
    report(/** @type {number} */ code, /** @type {number} */ col, /** @type {number} */ row, end = 'M') {
      app.input(`\x1b[<${code};${col + 1};${row + 1}${end}`);
    },
    area(frame = 'wide') { return editor.snapshot().section.layout.frames[frame].places?.title?.area; },
    status() { return app.screen().at(-3); },
  };
}

for (const [columns, rows, scheme] of /** @type {const} */ ([[160, 48, 'dark'], [100, 32, 'light']])) {
  test(`deterministic ${columns}×${rows} screen with canvas, field binding and proof bar`, () => {
    const { app } = setup(columns, rows, { scheme });
    const expected = readFileSync(new URL(`./screen-${columns}x${rows}.snap`, import.meta.url), 'utf8');
    assert.equal(app.screen().join('\n') + '\n', expected);
    assert.notEqual(app.cell(0, 0).bg, app.cell(0, 3).bg);
    const { x, y } = app.find('<-> doc.title');
    assert.notEqual(app.cell(x, y).bg, app.cell(x - 2, y).bg);
  });
}

test('arrow edits share undo and redo and keep breakpoint changes out of history', () => {
  const { app, area, click, status } = setup();
  app.press('right');
  assert.deepEqual(area(), [1, 2, 5, 16]);
  app.press('shift+down');
  assert.deepEqual(area(), [1, 2, 6, 16]);
  assert.match(status(), /Undo 2/);
  click('1·360');
  assert.match(status(), /compact \/ 360px/);
  assert.equal(area('compact'), undefined);
  app.press('down');
  assert.deepEqual(area('compact'), [6, 1, 11, 9]);
  assert.match(status(), /Undo 3/);
  app.press('ctrl+z');
  assert.equal(area('compact'), undefined);
  app.press('ctrl+shift+z');
  assert.deepEqual(area('compact'), [6, 1, 11, 9]);
  for (const [key, width] of [[2, 768], [3, 1024], [4, 1280], [5, 1440]]) {
    app.press(String(key));
    assert.match(status(), new RegExp(`wide / ${width}px`));
  }
  assert.deepEqual(area(), [1, 2, 6, 16]);
  assert.match(status(), /Undo 3/);
  app.press('ctrl+z');
  app.press('ctrl+z');
  assert.deepEqual(area(), [1, 2, 5, 16]);
  app.press('ctrl+y');
  assert.deepEqual(area(), [1, 2, 6, 16]);
});

test('pointer previews are reversible, drags commit once and selection handles resize', () => {
  const { app, area, report, status } = setup();
  const { x, y } = app.find('The ridge trail');
  report(0, x, y);
  report(32, x + 5, y + 1);
  report(32, x + 10, y + 2);
  assert.deepEqual(area(), [1, 1, 5, 15]);
  assert.match(status(), /Undo 0.*Parity: preview/);
  app.press('escape');
  report(0, x + 10, y + 2, 'm');
  assert.deepEqual(area(), [1, 1, 5, 15]);
  report(0, x, y);
  report(32, x + 10, y + 2);
  report(0, x + 10, y + 2, 'm');
  assert.deepEqual(area(), [2, 3, 6, 17]);
  assert.match(status(), /Undo 1.*Parity: shared geometry/);
  app.press('ctrl+z');
  const bottom = app.screen().findLastIndex((line) => line.includes('▪'));
  const right = app.screen()[bottom].lastIndexOf('▪');
  report(0, right, bottom);
  report(32, right + 10, bottom + 2);
  report(0, right + 10, bottom + 2, 'm');
  assert.deepEqual(area(), [1, 1, 6, 17]);
  assert.match(status(), /Undo 1.*Redo 0/);
  app.press('ctrl+z');
  assert.deepEqual(area(), [1, 1, 5, 15]);
});

/** @type {Record<string, (rig: ReturnType<typeof setup>, x: number, y: number) => void>} */
const dragCancels = {
  Tab: ({ app }) => app.press('tab'),
  wheel: ({ app }, x, y) => app.wheel(x, y, 'down'),
  'wheel outside the canvas': ({ app }) => app.wheel(0, 0, 'up'),
  'inspector click': ({ app, report }) => {
    const { x, y } = app.find('Choose field');
    report(0, x, y);
  },
  'inspector shortcut': ({ app }) => app.press('n'),
};

for (const [action, cancel] of Object.entries(dragCancels)) {
  test(`${action} cancels a canvas drag before release`, () => {
    const rig = setup(100, 32);
    const { app, report, snapshot, status } = rig;
    const before = snapshot();
    const { x, y } = app.find('The ridge trail');
    report(0, x, y);
    report(32, x + 10, y + 2);
    assert.match(status(), /Parity: preview/);
    cancel(rig, x, y);
    assert.match(status(), /Parity: shared geometry/);
    report(32, x + 15, y + 3);
    report(0, x + 15, y + 3, 'm');
    assert.deepEqual(snapshot(), before);
    assert.match(status(), /Undo 0/);
  });
}

test('clicks and tab select in reading order, and changing terminal size keeps selection', () => {
  const { app, click, status } = setup();
  click('Route map');
  assert.match(status(), /Selected: map/);
  app.press('tab');
  assert.match(status(), /Selected: notes/);
  app.resize(100, 32);
  app.press('shift+tab');
  assert.match(status(), /Selected: map/);
  app.press('escape');
  assert.match(status(), /Selected: —/);
});

test('field picker and new field flow exchange reversible binding ops with the adapter', () => {
  const seen = [];
  const binding = {
    ...localBindings,
    apply(state, op) {
      seen.push(op.op);
      return localBindings.apply(state, op);
    },
  };
  const { app, snapshot, click, status } = setup(100, 32, { binding });
  click('Choose field');
  app.press('down');
  app.press('enter');
  assert.equal(bindingField(snapshot().section.blocks[0]), 'intro');
  assert.ok(app.find('<-> doc.intro'));
  click('+ New field');
  app.type('details.subtitle');
  app.press('enter');
  const next = snapshot();
  assert.equal(next.schema.fields.at(-1).name, 'details.subtitle');
  assert.equal(next.doc.details['subtitle'], demoOptions.doc.intro);
  assert.equal(bindingField(next.section.blocks[0]), 'details.subtitle');
  assert.match(status(), /Undo 2/);
  app.press('ctrl+z');
  assert.equal(bindingField(snapshot().section.blocks[0]), 'intro');
  assert.deepEqual(snapshot().doc, demoOptions.doc);
  app.press('ctrl+y');
  assert.deepEqual(snapshot(), next);
  assert.deepEqual(seen, ['bind-field', 'add-doc-field', 'restore-local-fields', 'restore-local-fields']);
});

for (const [open, title] of [['b', 'Choose'], ['n', 'New field name']]) {
  test(`${open} inspector keeps canvas, history, and quit keys inside the panel`, () => {
    let quits = 0;
    const { app, keys, snapshot, status } = setup(100, 32, { quit: () => { quits++; } });
    app.press('right');
    app.press('shift+down');
    app.press('ctrl+z');
    assert.match(status(), /Undo 1.*Redo 1/);
    app.press(open);
    assert.ok(app.find(title));
    const before = snapshot();
    const statusBefore = status();
    for (const key of ['up', 'down', 'shift+up', 'shift+down', 'left', 'right', 'shift+left', 'shift+right',
      'tab', 'shift+tab', 'pageup', 'pagedown', 'ctrl+z', 'ctrl+y', 'ctrl+shift+z', 'q']) {
      app.press(key);
      assert.deepEqual(snapshot(), before, key);
      assert.equal(status(), statusBefore, key);
      assert.ok(app.find(title), key);
    }
    assert.equal(quits, 0);
    assert.equal(keys(createKeyReader().read('\x03')[0], app.frame), false);
    app.press('escape');
    app.press('q');
    assert.equal(quits, 1);
  });
}

test('invalid or duplicate field names leave the document and history unchanged', () => {
  const { app, snapshot, status } = setup(100, 32);
  const before = snapshot();
  app.press('n');
  app.type('constructor.name');
  app.press('enter');
  assert.match(app.screen().at(-1), /Use a field name/);
  app.press('ctrl+u');
  app.type('title');
  app.press('enter');
  assert.match(app.screen().at(-1), /overlaps an existing field/);
  assert.match(status(), /Undo 0/);
  assert.deepEqual(snapshot(), before);
});
