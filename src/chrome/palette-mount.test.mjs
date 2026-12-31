import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
import { createStack } from '../history/stack.js';
import { applyInsertAfter } from '../ops/insert-after.js';
import { applyOp, OpRefused } from '../ops/place.js';
import { applyRemoveBlock } from '../ops/remove-block.js';
import { createMockDoc, MockElement, paletteHandles } from '../../test-support/palette-dom.mjs';
import { mount } from './palette-mount.js';

const VERBS = { 'insert-after': applyInsertAfter, 'remove-block': applyRemoveBlock };
const applyAny = (section, op) => (Object.hasOwn(VERBS, op.op) ? VERBS[op.op] : applyOp)(section, op);

/** Mounts against an in-memory editor shaped like <bp-agility>, whose edits run through the history stack. */
function setup({ section = createM1Page(), selected = [], frame = 'wide', apply = undefined, schema = null } = {}) {
  const doc = createMockDoc();
  const nav = new MockElement('nav', doc);
  const state = { section, selected, frame, readOnly: false, rev: '1', history: createStack({ apply: applyAny }) };
  const calls = { batches: [], focus: [] };
  const editor = {
    get section() { return structuredClone(state.section); },
    get selected() { return [...state.selected]; },
    get frame() { return state.frame; },
    get readOnly() { return state.readOnly; },
    get rev() { return state.rev; },
    ...(schema && { schema, doc: {} }),
    apply: apply ?? ((ops, label) => {
      calls.batches.push({ ops, label });
      state.section = state.history.gesture(state.section, label, ops).section;
      state.rev = String(Number(state.rev) + 1);
      return true;
    }),
    focusBlock: (id) => {
      calls.focus.push(id);
      if (!state.section.blocks.some((block) => block.id === id)) return false;
      state.selected = [id];
      doc.activeElement = { blockId: id };
      return true;
    },
  };
  const ui = mount(/** @type {any} */ ({ doc, editor, nav }));
  return { doc, state, calls, ui, nav, trigger: ui.trigger, panel: ui.panel, ...paletteHandles(ui) };
}

const ids = (section) => section.blocks.map(({ id }) => id);
const HERO = ['hero-title-1', 'hero-intro-1', 'hero-action-1'];
const shape = (ops) => ops.map(({ op, frame, id, afterId }) => [op, frame ?? afterId ?? null, id ?? null]);

/** No two places in a frame share a cell, and the section holds seam 1. */
function assertClean(section) {
  assert.deepEqual(validateSection(section), []);
  for (const [name, frame] of Object.entries(section.layout.frames)) {
    const places = Object.entries(frame.places ?? {});
    for (const [i, [a, { area: p }]] of places.entries()) {
      for (const [b, { area: q }] of places.slice(i + 1)) {
        const overlap = p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
        assert.ok(!overlap, `${name}: ${a} overlaps ${b}`);
      }
    }
  }
}

test('mounts "+ Block" in the nav as a closed BarkUI popover: a native button slot and a titled palette', () => {
  const { ui, nav, trigger, panel, click, press, calls } = setup();
  const [popover] = nav.children;
  assert.equal(popover, ui.popover);
  assert.equal(popover.tag, 'ui-popover');
  const [wrap, content] = popover.children;
  assert.equal(wrap.tag, 'ui-popover-trigger');
  assert.deepEqual(wrap.children, [trigger]);
  assert.equal(/** @type {any} */ (trigger).tag, 'button',
    'a native button, like the nav\'s other buttons, never a span role=button');
  assert.equal(trigger.type, 'button');
  assert.equal(trigger.dataset.slot, 'button');
  assert.equal(trigger.textContent, '+ Block');
  assert.equal(content.tag, 'ui-popover-content');
  assert.ok(content.id);
  assert.match(content.style.cssText, /min\(100vw - 32px, 30rem\)/);
  assert.deepEqual([content.getAttribute('side'), content.getAttribute('align')], ['bottom', 'end'],
    'it opens under its trigger, not in the panel row under the canvas');
  const [title, body] = content.children;
  assert.equal(title.tag, 'ui-popover-title');
  assert.equal(title.textContent, 'Add a block', 'the palette has a heading');
  assert.equal(body, panel);
  assert.match(panel.querySelector('ul').style.cssText, /list-style: none/, 'no bullets');
  assert.equal(ui.isOpen(), false);

  click();
  assert.equal(ui.isOpen(), true);
  press('hero');
  assert.equal(calls.batches.length, 1, 'opening through the trigger planned against the page');
  assert.equal(ui.isOpen(), false, 'an insert closes it');
  click();
  click();
  assert.equal(ui.isOpen(), false, 'the trigger toggles');
});

test('inserts after the selected block as seam 2 ops: inserts, then shifted rows, then the new places', () => {
  const { state, calls, click, press, ui, status, doc } = setup({ selected: ['p1'] });
  click();
  press('hero');
  assert.equal(calls.batches.length, 1, 'one gesture is one batch');
  const { ops, label } = calls.batches[0];
  assert.equal(label, 'Inserted Hero');
  assert.deepEqual(shape(ops), [
    ['insert-after', 'p1', null], ['insert-after', 'hero-title-1', null], ['insert-after', 'hero-intro-1', null],
    // wide: p1 ends at row 7 but img spans 4-8, so the cut is row 8 and img stays; a1 moves down 3 rows
    ['place', 'wide', 'a1'], ['place', 'compact', 'img'], ['place', 'compact', 'a1'],
    ...['wide', 'compact'].flatMap((frame) => HERO.map((id) => ['place', frame, id])),
  ]);
  assert.deepEqual(ops.slice(0, 3).map(({ block }) => block.id), HERO);
  assert.ok(ops.every((op) => !('derived' in op)), 'both frames were pinned already');
  const cells = ops.filter(({ op }) => op === 'place').map(({ frame, id }) => `${frame} ${id}`);
  assert.equal(new Set(cells).size, cells.length, 'one place per (frame, block): the ops commute');

  assert.deepEqual(ids(state.section), ['h1', 'p1', ...HERO, 'img', 'a1']);
  const { wide, compact } = state.section.layout.frames;
  assert.deepEqual(wide.places['hero-title-1'].area, [8, 2, 9, 22]);
  assert.deepEqual(wide.places.img, createM1Page().layout.frames.wide.places.img);
  assert.deepEqual(wide.places.a1.area, [11, 2, 13, 8]);
  assert.deepEqual(compact.places['hero-title-1'].area, [6, 1, 7, 9]);
  assert.deepEqual(compact.places.img, { area: [9, 1, 15, 9], focal: [0.5, 0.5] }, 'a moved box keeps its focal');
  assert.deepEqual(compact.places.a1.area, [15, 1, 17, 9]);
  assertClean(state.section);
  assert.deepEqual(calls.focus, ['hero-title-1']);
  assert.deepEqual(doc.activeElement, { blockId: 'hero-title-1' }, 'focus lands on the first new block');
  assert.equal(ui.isOpen(), false);
  assert.equal(status.textContent, '');
});

test('with no single selection it inserts after the section\'s last block, never append-block', () => {
  for (const selected of [[], ['h1', 'p1']]) {
    const { state, calls, click, press } = setup({ selected });
    const before = structuredClone(state.section);
    click();
    press('callout-card');
    const { ops } = calls.batches[0];
    // Barkpark's append-block goes to the document's top level, outside the section; insert-after stays inside it
    assert.deepEqual(shape(ops.slice(0, 1)), [['insert-after', 'a1', null]]);
    assert.ok(ops.every(({ op }) => op !== 'append-block'));
    assert.deepEqual(ids(state.section), ['h1', 'p1', 'img', 'a1', 'callout-card-message-1']);
    assert.deepEqual(state.section.layout.frames.wide.places['callout-card-message-1'].area, [10, 2, 11, 16]);
    assert.deepEqual(state.section.layout.frames.compact.places['callout-card-message-1'].area, [14, 1, 15, 9]);
    assertClean(state.section);
    const undone = state.history.undo(state.section);
    assert.deepEqual(undone.section, before, 'one undo takes it back');
    assert.deepEqual(state.history.redo(undone.section).section, state.section, 'and redo puts it back');
  }
});

test('an empty section has disabled add buttons and explains why when the palette opens', () => {
  const empty = createM1Page();
  empty.blocks = [];
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  const { state, calls, click, press, ui, status, panel } = setup({ section: empty });
  const before = structuredClone(state.section);
  click();
  assert.equal(status.textContent, 'This page has no blocks, so there is nowhere to place one. '
    + 'Use Start again on the canvas for a page to write on.');
  const mockPanel = /** @type {MockElement} */ (/** @type {unknown} */ (panel));
  const buttons = mockPanel.descendants().filter(({ tag }) => tag === 'ui-button');
  assert.ok(buttons.length > 0);
  assert.ok(buttons.every((button) => button.hasAttribute('disabled')));
  press('paragraph');
  press('metric-strip');
  assert.equal(calls.batches.length, 0);
  assert.deepEqual(state.section, before);
  assert.equal(ui.isOpen(), true, 'the palette stays open to say why');
});

test('the insertion is one history entry and one undo takes it back exactly', () => {
  const { state, click, press } = setup({ selected: ['img'] });
  const before = structuredClone(state.section);
  click();
  press('split-feature');
  assert.equal(state.history.steps('undo').length, 1);
  assert.equal(state.history.title('undo'), 'Undo Inserted Split feature');
  const undone = state.history.undo(state.section);
  assert.deepEqual(undone.section, before);
  assert.deepEqual(state.history.redo(undone.section).section, state.section);
});

test('Form group adds one form, its title and intro its own words, in any host', () => {
  for (const options of [{}, { schema: { type: 'page', fields: [] } }]) {
    const { state, calls, click, press, ui, doc } = setup({ selected: ['p1'], ...options });
    click();
    press('form-group');
    const added = state.section.blocks.filter(({ id }) => id.startsWith('form-group-'));
    assert.deepEqual(added.map(({ type, title, intro, binding }) => [type, title, intro, binding]),
      [['form', 'Form title', 'Add form instructions.', undefined]]);
    assert.deepEqual(calls.batches.map(({ label }) => label), ['Inserted Form group']);
    assert.deepEqual(doc.activeElement, { blockId: 'form-group-form-1' }, 'focus goes to the new form');
    assert.equal(ui.isOpen(), false);
    assertClean(state.section);
  }
});

test('a template that fails to commit leaves the draft as it was', () => {
  for (const apply of [() => false, () => { throw new OpRefused('invalid', 'no'); }]) {
    const { state, calls, click, press, ui, status } = setup({ selected: ['p1'], apply });
    const before = structuredClone(state.section);
    click();
    press('hero');
    assert.deepEqual(state.section, before);
    assert.deepEqual(calls.focus, []);
    assert.equal(ui.isOpen(), true);
    assert.match(status.textContent, /Could not add the block/);
  }

  // the palette cannot plan the template: no wide frame
  const narrow = createM1Page();
  delete narrow.layout.frames.wide;
  narrow.layout.frames.compact.ref = true;
  const { state, calls, click, press, status } = setup({ section: narrow, frame: 'wide' });
  click();
  press('hero');
  assert.equal(calls.batches.length, 0);
  assert.deepEqual(state.section, narrow);
  assert.match(status.textContent, /Could not add Hero/);
});

test('a page, frame or revision that changed under the open list gets the block', () => {
  const changes = {
    section: (state) => {
      state.section = { ...state.section, blocks: state.section.blocks.slice(0, 1) };
      for (const frame of Object.values(state.section.layout.frames)) frame.places = { h1: frame.places.h1 };
    },
    frame: (state) => { state.frame = 'compact'; },
    rev: (state) => { state.rev = '7'; },
  };
  for (const [what, change] of Object.entries(changes)) {
    const { state, calls, click, press } = setup();
    click();
    change(state);
    press('hero');
    assert.equal(calls.batches.length, 1, what);
    assertClean(state.section);
  }
});

test('focus goes back to the button that opened it when the new block cannot be shown yet', () => {
  const { doc, slot, click, press, ui } = setup({ apply: () => true });
  const other = /** @type {any} */ (new MockElement('button', doc));
  ui.triggers.push(other);
  for (const used of [other, slot]) {
    used.setAttribute('aria-expanded', 'true');
    click();
    press('hero');
    assert.equal(doc.activeElement, used);
  }
});
