import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createHistoryPanel } from '../chrome/history-panel.js';
import { createM1Page } from '../model/m1-page.js';
import { createController } from './controller.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const move = { key: 'ArrowRight', altKey: true };
const resize = { key: 'ArrowUp', altKey: true, shiftKey: true };
const altUp = { key: 'Alt' };
const shiftUp = { key: 'Shift', altKey: true };

function mount(frame = 'wide') {
  const section = createM1Page(), events = [];
  section.blocks.find(({ id }) => id === 'p1').label = 'Note';
  const ctrl = createController({
    getFrame: () => frame,
    isReadOnly: () => false,
    onRender() {},
    onSyncChrome() {},
    onSyncSelection() {},
    onFocusSelected() {},
    onEmit: (name, detail) => events.push({ name, detail }),
  });
  ctrl.setSection(section);
  ctrl.select(['h1']);
  return { ctrl, section, events };
}

test('a resize and a move produce one labelled History row each, and Undo restores the starting areas', () => {
  const { ctrl, section, events } = mount();
  const { window } = new JSDOM();
  try {
    const panel = createHistoryPanel(window.document, { onUndo: ctrl.undo });
    const rows = () => {
      panel.sync({ undoSteps: ctrl.historySteps('undo'), redoSteps: ctrl.historySteps('redo') });
      return [...panel.panel.querySelectorAll('li')].map((row) => row.textContent);
    };

    for (let i = 0; i < 3; i++) assert.equal(ctrl.handleKey(move), true);
    ctrl.releaseKey(shiftUp);
    assert.deepEqual(rows(), [], 'release of an unrelated modifier leaves the move open');
    ctrl.releaseKey(altUp);
    assert.deepEqual(rows(), ['Moved Heading “Hero” · Current revision']);
    const moved = ctrl.section;
    assert.deepEqual(moved.layout.frames.wide.places.h1.area, [1, 5, 4, 15]);

    ctrl.handleKey(resize);
    ctrl.handleKey(resize);
    ctrl.releaseKey(shiftUp);
    assert.equal(events.filter(({ name }) => name === 'ops').length, 2);
    assert.deepEqual(rows(), ['Resized Heading “Hero” · Current revision', 'Moved Heading “Hero”']);
    panel.panel.querySelector('[aria-label=Undo] [data-slot=toolbar-button]').dispatchEvent(new window.Event('click'));
    assert.deepEqual(ctrl.section, moved);
    assert.deepEqual(rows(), [
      'Resized Heading “Hero” · Undone', 'Moved Heading “Hero” · Current revision',
    ]);
    assert.equal(ctrl.undo(), true);
    assert.deepEqual(ctrl.section, section);
    // With every edit undone, the current row names the page it shows.
    assert.deepEqual(rows(), [
      'Resized Heading “Hero” · Undone', 'Moved Heading “Hero” · Undone',
      'Before your edits · Current revision',
    ]);
    assert.equal(ctrl.undo(), false);
  } finally {
    window.close();
  }
});

test('selection, a different edit and idle each close a run', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ctrl, section } = mount();
  ctrl.handleKey(move);
  ctrl.handleKey(move);
  ctrl.select(['p1']);
  ctrl.handleKey(move);
  ctrl.handleKey(move);
  ctrl.apply({ op: 'patch-block', id: 'p1', set: { text: 'Changed words' } }, 'Edited note');
  ctrl.handleKey({ ...move, key: 'ArrowLeft' });
  t.mock.timers.tick(1000);
  assert.deepEqual(ctrl.historySteps('undo').map(({ label, before }) => [label, before.ids[0]]), [
    ['Moved Paragraph “Note”', 'p1'],
    ['Edited note', 'p1'],
    ['Moved Paragraph “Note”', 'p1'],
    ['Moved Heading “Hero”', 'h1'],
  ]);
  for (let i = 0; i < 4; i++) assert.equal(ctrl.undo(), true);
  assert.deepEqual(ctrl.section, section);
});

test('a run that returns to its original area leaves no history', () => {
  const { ctrl, section } = mount();
  ctrl.handleKey(move);
  ctrl.handleKey({ ...move, key: 'ArrowLeft' });
  ctrl.releaseKey(altUp);
  assert.equal(ctrl.canUndo(), false);
  assert.deepEqual(ctrl.section, section);
});

test('one undo restores a derived frame after multiple resizes', () => {
  const { ctrl, section } = mount('compact');
  delete section.layout.frames.compact.places;
  delete section.layout.frames.compact.pin;
  ctrl.setSection(section);
  ctrl.select(['h1']);
  assert.equal(ctrl.handleKey({ ...resize, key: 'ArrowDown' }), true);
  assert.equal(ctrl.handleKey({ ...resize, key: 'ArrowDown' }), true);
  ctrl.releaseKey(shiftUp);
  assert.ok(ctrl.section.layout.frames.compact.places);
  assert.equal(ctrl.undo(), true);
  assert.deepEqual(ctrl.section, section);
  assert.equal(ctrl.canUndo(), false);
});

test('an async rejection rolls back the whole run and a retry uses one submitted batch', async () => {
  const { ctrl, section, events } = mount();
  const requests = [];
  ctrl.accept = (ops) => {
    requests.push(ops);
    return requests.length === 1 ? Promise.reject(new Error('Resize refused')) : Promise.resolve({ rev: '7' });
  };
  function pressTwice() {
    ctrl.handleKey(resize);
    ctrl.handleKey(resize);
    ctrl.releaseKey(shiftUp);
  }

  pressTwice();
  assert.deepEqual(ctrl.section, section);
  await Promise.resolve();
  assert.equal(ctrl.canUndo(), false);
  assert.equal(events.find(({ name }) => name === 'error').detail.message, 'Resize refused');
  pressTwice();
  await Promise.resolve();
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], requests[0]);
  assert.equal(requests[1].filter(({ id }) => id === 'h1').length, 1);
  assert.equal(ctrl.undoTitle(), 'Undo Resized Heading “Hero”');
});
