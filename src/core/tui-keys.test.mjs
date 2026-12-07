import assert from 'node:assert/strict';
import test from 'node:test';
import { createTuiKeyRouter } from './tui-keys.js';

/** @returns {import('./tui-flow.js').WebSection} */
function guide() {
  return {
    type: 'section', id: 'guide', blocks: [
      { id: 'title', type: 'heading', level: 1, text: 'Island guide', binding: { field: 'page.title' } },
      { id: 'sail', type: 'action', binding: { field: 'travel.booking', mode: 'link' } },
      { id: 'intro', type: 'paragraph' },
      { id: 'schedule', type: 'heading', level: 2, readOnly: true },
      { id: 'reserve', type: 'button', disabled: true },
      { id: 'details', type: 'cards' },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24, ref: true, places: {
        title: { area: [1, 1, 2, 7] }, sail: { area: [1, 7, 2, 25] }, intro: { area: [3, 1, 4, 25] },
        schedule: { area: [24, 1, 27, 25] }, reserve: { area: [32, 1, 34, 25] },
        details: { area: [46, 1, 49, 25] },
      } } },
    },
  };
}

const ids = ['title', 'sail', 'intro', 'schedule', 'reserve', 'details'];
/** @param {{ state: { blockId: string | null } }[]} steps */
const stops = (steps) => steps.map(({ state }) => state.blockId);

for (const { cols, rows, offsets, right } of [
  { cols: 80, rows: 24, offsets: [0, 0, 0, 2, 9, 24], right: 'title' },
  { cols: 100, rows: 32, offsets: [0, 0, 0, 0, 1, 16], right: 'sail' },
  { cols: 160, rows: 48, offsets: [0, 0, 0, 0, 0, 0], right: 'sail' },
]) {
  test(`${cols} columns preserve both Tab routes and scroll to each pane`, () => {
    const router = createTuiKeyRouter(guide(), { cols, rows });
    const forward = router.simulate(Array(ids.length + 1).fill('Tab'));
    assert.deepEqual(stops(forward.steps), [...ids, null]);
    assert.deepEqual(forward.steps.map(({ state }) => state.scrollTop), [...offsets, offsets.at(-1)]);
    assert.deepEqual(forward.steps.at(-1).effect, { type: 'exit-focus' });
    const back = router.simulate(Array(ids.length + 1).fill('Shift+Tab'), forward.state);
    assert.deepEqual(stops(back.steps), [...ids.toReversed(), null]);
    assert.deepEqual(back.steps.at(-1).effect, { type: 'exit-focus' });
    assert.deepEqual(router.dispatch('Tab', back.state).state, {
      blockId: 'title', bindingPath: 'doc.page.title', scrollTop: 0, stage: 1,
    });
  });

  test(`${cols} columns use pane positions for horizontal moves and reading order for vertical moves`, () => {
    const router = createTuiKeyRouter(guide(), { cols, rows });
    const { steps } = router.simulate([
      'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowDown', 'ArrowUp',
      'End', 'ArrowDown', 'Home', 'Escape', 'ArrowUp',
    ]);
    assert.deepEqual(stops(steps), [
      'title', 'title', right, 'title', 'sail', 'intro', 'sail', 'details', 'details', 'title', null, 'details',
    ]);
  });
}

test('normalizes chords and emits activation, field and history requests for the host', () => {
  const router = createTuiKeyRouter(guide());
  const { steps } = router.simulate([
    'Tab', 'Enter', ' shift + = ', 'ArrowDown', 'Enter', '+', 'Ctrl+Z', ' SHIFT+ctrl+Z ', 'Ctrl+Y',
    'ArrowDown', 'ArrowDown', '+', 'ArrowDown', 'Enter', 'End', '+',
  ]);
  assert.equal(steps[1].effect, null);
  assert.equal(steps[1].findings[0].code, 'binding-unavailable');
  assert.deepEqual(steps[2].effect, { type: 'new-field', blockId: 'title', bindingPath: 'doc.page.title' });
  assert.deepEqual(steps[4].effect, { type: 'activate', blockId: 'sail', bindingPath: 'doc.travel.booking' });
  assert.deepEqual(steps[5].effect, { type: 'new-field', blockId: 'sail', bindingPath: 'doc.travel.booking' });
  assert.deepEqual(steps.slice(6, 9).map(({ effect }) => effect.type), ['undo', 'redo', 'redo']);
  for (const index of [11, 13, 15]) {
    assert.equal(steps[index].effect, null);
    assert.equal(steps[index].findings[0].code, 'binding-unavailable');
  }
});

for (const profile of /** @type {const} */ (['page-builder', 'tui-workspace'])) {
  test(`${profile} can toggle the preview stage in both directions without moving focus`, () => {
    const router = createTuiKeyRouter(guide(), { cols: 100, rows: 32, profile });
    const { steps } = router.simulate(['End', 'Ctrl+P', 'Ctrl+P']);
    assert.deepEqual(steps[1].effect, { type: 'toggle-preview', stage: 2 });
    assert.deepEqual(steps[1].state, { ...steps[0].state, stage: 2 });
    assert.deepEqual(steps[2].effect, { type: 'toggle-preview', stage: 1 });
    assert.deepEqual(steps[2].state, steps[0].state);
  });
}

for (const profile of /** @type {const} */ (['email-composer', 'word-doc'])) {
  test(`${profile} reports unavailable bindings and keeps navigation usable`, () => {
    const router = createTuiKeyRouter(guide(), { profile, bindings: [{ chord: 'Ctrl+Z', command: 'new-field' }] });
    assert.deepEqual(router.findings.map(({ code, path }) => [code, path]), [
      ['binding-unavailable', '+'], ['binding-unavailable', 'ctrl+p'], ['binding-unavailable', 'ctrl+z'],
    ]);
    const { steps } = router.simulate(['Tab', '+', 'Ctrl+P', 'Ctrl+Z', 'Shift+Tab']);
    assert.deepEqual(steps.map(({ effect }) => effect?.type ?? null), ['focus', null, null, 'undo', 'exit-focus']);
    assert.deepEqual(stops(steps), ['title', 'title', 'title', 'title', null]);
    for (const step of steps.slice(1, 4)) assert.equal(step.findings[0].code, 'binding-unavailable');
    assert.equal(steps[2].state.stage, 1);
  });
}

test('read-only projections retain activation and traversal while editing shortcuts report their restriction', () => {
  const router = createTuiKeyRouter(guide(), { readOnly: true });
  const { steps } = router.simulate(['Tab', '+', 'Tab', 'Enter', 'Ctrl+Z', 'Ctrl+Y', 'Escape']);
  assert.deepEqual(steps.map(({ effect }) => effect?.type ?? null), [
    'focus', null, 'focus', 'activate', null, null, 'exit-focus',
  ]);
  for (const index of [1, 4, 5]) assert.match(steps[index].findings[0].message, /writable section/);
});

test('jumps list canonical block and landmark IDs and reveal the chosen pane', () => {
  const router = createTuiKeyRouter(guide());
  const { steps } = router.simulate([
    'Ctrl+G', 'Ctrl+Shift+G', { chord: 'Ctrl+G', targetId: 'details' },
    { chord: 'Ctrl+Shift+G', targetId: 'intro' }, { chord: 'Ctrl+G', targetId: 'constructor' },
    { chord: 'Ctrl+Shift+G', targetId: 'schedule' }, 'Escape',
  ]);
  assert.deepEqual(steps[0].effect, { type: 'choose-block', blockIds: ids });
  assert.deepEqual(steps[1].effect, { type: 'choose-landmark', blockIds: ['title', 'schedule'] });
  assert.deepEqual(steps[2].state, { blockId: 'details', scrollTop: 24, bindingPath: null, stage: 1 });
  for (const step of steps.slice(3, 5)) {
    assert.equal(step.effect, null);
    assert.equal(step.findings[0].code, 'binding-unavailable');
    assert.deepEqual(step.state, steps[2].state);
  }
  assert.deepEqual(steps[5].state, { blockId: 'schedule', scrollTop: 23, bindingPath: null, stage: 1 });
  assert.deepEqual(steps[6].effect, { type: 'exit-focus' });
});

test('reports normalized conflicts and preserves the three focus exits', () => {
  const router = createTuiKeyRouter(guide(), { bindings: [
    { chord: ' TAB ', command: 'undo' }, { chord: 'shift + tab', command: 'redo' },
    { chord: 'escape', command: 'toggle-preview' }, { chord: 'Ctrl + z', command: 'new-field' },
    { chord: 'Shift+Ctrl+Z', command: 'redo' }, { chord: 'Ctrl+Ctrl+J', command: 'jump-block' },
  ] });
  const { steps } = router.simulate(['Tab', 'Ctrl+Z', 'Escape', 'Shift+Tab', 'Tab', 'Ctrl+Shift+Z', 'F9']);
  assert.deepEqual(router.findings.map(({ code, path }) => [code, path]), [
    ['invalid-binding', 'Ctrl+Ctrl+J'], ['binding-conflict', 'tab'], ['binding-conflict', 'shift+tab'],
    ['binding-conflict', 'escape'], ['binding-conflict', 'ctrl+z'],
  ]);
  assert.deepEqual(stops(steps), ['title', 'title', null, 'details', null, null, null]);
  assert.deepEqual(steps.map(({ effect }) => effect?.type ?? null), [
    'focus', null, 'exit-focus', 'focus', 'exit-focus', 'redo', null,
  ]);
  assert.match(steps[1].findings[0].message, /undo, new-field/);
  assert.deepEqual(steps[6].findings, []);
});

test('empty projections yield focus and report the lack of jump targets', () => {
  const router = createTuiKeyRouter({ type: 'section', id: 'empty', blocks: [] });
  const { steps } = router.simulate(['Tab', 'Shift+Tab', 'ArrowRight', 'Ctrl+G', 'Enter', '+', 'Escape']);
  assert.deepEqual(stops(steps), Array(7).fill(null));
  assert.deepEqual(steps.map(({ effect }) => effect?.type ?? null), [
    'exit-focus', 'exit-focus', 'exit-focus', null, null, null, 'exit-focus',
  ]);
  for (const step of steps.slice(3, 6)) assert.equal(step.findings[0].code, 'binding-unavailable');
});

test('simulates repeatably with frozen inputs and re-enters after stale focus', () => {
  const section = guide();
  const snapshot = structuredClone(section);
  section.blocks.forEach(Object.freeze);
  Object.freeze(section.blocks);
  Object.freeze(section);
  const binding = /** @type {const} */ ({ chord: 'Alt+T', command: 'toggle-preview' });
  const bindings = Object.freeze([Object.freeze(binding)]);
  /** @type {import('./tui-keys.js').State} */
  const state = Object.freeze({ blockId: 'missing', bindingPath: null, scrollTop: 15, stage: 1 });
  const jump = Object.freeze({ chord: 'Ctrl+G', targetId: 'details' });
  const sequence = Object.freeze(['Tab', 'alt+t', jump, 'Shift+Tab', 'Escape']);
  const router = createTuiKeyRouter(section, { bindings });
  const run = router.simulate(sequence, state);
  assert.deepEqual(stops(run.steps), ['title', 'title', 'details', 'reserve', null]);
  assert.deepEqual(run.state, { blockId: null, bindingPath: null, scrollTop: 24, stage: 2 });
  assert.deepEqual(router.simulate(sequence, state), run);
  assert.deepEqual(router.simulate([], state), { state, steps: [] });
  assert.deepEqual(section, snapshot);
});
