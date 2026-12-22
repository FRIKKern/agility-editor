import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addedSaid, mount as mountPalette } from '../chrome/palette-mount.js';
import { createM1Page } from '../model/m1-page.js';
import { createMockDoc, MockElement, paletteHandles } from '../../test-support/palette-dom.mjs';
import { idTree, patchPage } from '../../test-support/barkpark-patch.mjs';
import { mount } from './embed-harness.mjs';

const HERO = ['hero-title-1', 'hero-intro-1', 'hero-action-1'];
const ids = (section) => section.blocks.map(({ id }) => id);

/** <bp-agility> from the embed harness with "+ Block" mounted beside it, as the standalone shell does. */
function setup(section = createM1Page(), attrs = {}) {
  const { el, doc, details } = mount(attrs, section);
  const chrome = createMockDoc();
  const nav = new MockElement('nav', chrome);
  /** @type {[string, boolean | undefined][]} */ const said = [];
  const say = (/** @type {string} */ text, /** @type {boolean} */ quiet) => said.push([text, quiet]);
  const ui = mountPalette(/** @type {any} */ ({ doc: chrome, editor: el, nav, say }));
  const undoSlot = () => /** @type {HTMLElement} */ (el.querySelector('[aria-label="Undo"]').childNodes[0]);
  return { el, doc, details, undoSlot, said, ...paletteHandles(ui) };
}

test('+ Block through the element: one ops batch, one labelled undo step, focus on the new block', () => {
  const { el, doc, details, undoSlot, said, click, press } = setup();
  const before = el.section;
  el.focusBlock('h1');
  click();
  press('hero');
  assert.deepEqual(ids(el.section), ['h1', ...HERO, 'p1', 'img', 'a1']);
  const batches = details('ops');
  assert.equal(batches.length, 1, 'one gesture is one bp-agility:ops batch');
  assert.deepEqual(batches[0].ops.slice(0, 3).map(({ op, afterId }) => [op, afterId]),
    [['insert-after', 'h1'], ['insert-after', 'hero-title-1'], ['insert-after', 'hero-intro-1']]);
  assert.ok(batches[0].ops.every(({ section, ifRev }) => section === 's1' && ifRev === '0'));
  assert.equal(undoSlot().title, 'Undo: insert Hero', 'apply(ops, label) names the step');
  assert.deepEqual(el.selected, ['hero-title-1']);
  const box = /** @type {any} */ (doc.activeElement);
  assert.equal(box?.closest('[data-block-id]')?.getAttribute('data-block-id'), 'hero-title-1', 'where the Hero starts');
  assert.deepEqual([box.value, box.selectionStart, box.selectionEnd], ['Introduce your page', 0, 19], 'its words selected');
  assert.match(box.getAttribute('aria-description'), /^Added Hero: heading, paragraph, action\. Enter saves/);
  assert.deepEqual(said, [], 'the open box says what was added, so the palette does not say it too');

  assert.equal(el.undo(), true);
  assert.deepEqual(el.section, before, 'one undo takes every new block and place back');
  assert.equal(el.redoTitle(), 'Redo Inserted Hero');
  assert.equal(el.redo(), true);
  assert.deepEqual(ids(el.section), ['h1', ...HERO, 'p1', 'img', 'a1']);
  assert.equal(details('ops').length, 3, 'insert, undo and redo each save once');
});

test('el.apply keeps its seam 4 shape: no label is an "Edit" step', () => {
  const { el, undoSlot } = setup();
  assert.equal(el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 4, 13] }), true);
  assert.equal(undoSlot().title, 'Undo: edit');
  assert.equal(el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 4, 12] }, 'Moved a block'), true);
  assert.equal(undoSlot().title, 'Undo: move a block');
  assert.equal(el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 4, 13] }, /** @type {any} */ (7)), true);
  assert.equal(undoSlot().title, 'Undo: edit', 'a label that is not a string is ignored');
});

test('a derived compact frame is pinned by the insert and unpinned by its undo', () => {
  const section = createM1Page();
  delete section.layout.frames.compact.places;
  delete section.layout.frames.compact.pin;
  const { el, details, click, press } = setup(section, { frame: 'compact' });
  el.focusBlock('p1');
  click();
  press('hero');
  const [{ ops }] = details('ops');
  const compact = ops.filter(({ op, frame }) => op === 'place' && frame === 'compact');
  assert.ok(compact.length, 'the active derived frame gets places');
  assert.ok(compact[0].derived, 'its first place carries the derived boxes, which pin it');
  assert.ok(compact.slice(1).every((op) => !('derived' in op)));
  assert.ok(el.section.layout.frames.compact.places, 'compact is pinned now');
  assert.deepEqual(Object.keys(el.section.layout.frames.compact.places).sort(), [...ids(el.section)].sort());

  assert.equal(el.undo(), true);
  assert.equal('places' in el.section.layout.frames.compact, false, 'undo leaves compact derived again');
  assert.deepEqual(el.section, section);
});

test('every batch + Block saves, and its undo and redo, means the same on the host\'s page', () => {
  // the host holds the whole page, with s1 nested between top-level blocks; Patch's append-block would land after s1
  const top = { id: 'top', type: 'heading', text: 'Page' }, foot = { id: 'foot', type: 'divider' };
  const { el, details, click, press } = setup();
  let page = { version: 1, blocks: [top, el.section, foot] };
  click();
  press('hero'); // nothing selected: after s1's last block
  assert.ok(el.undo());
  assert.ok(el.redo());
  const batches = details('ops');
  assert.equal(batches.length, 3);
  for (const [i, { ops }] of batches.entries()) {
    assert.ok(ops.every(({ op }) => op !== 'append-block'), `batch ${i} sends no append-block`);
    // the arrangement ops (place, pin-frame) touch s1's layout only; the block-list ops are what Patch moves
    page = ops.filter(({ op }) => op.endsWith('-block') || op === 'insert-after').reduce(patchPage, page);
    assert.deepEqual(idTree(page.blocks), ['top', ['s1', ids(i === 1 ? createM1Page() : el.section)], 'foot'],
      `batch ${i}: the host's page has the element's blocks inside s1`);
  }
  assert.deepEqual(ids(el.section), ['h1', 'p1', 'img', 'a1', ...HERO]);
});

test('the words for an insert name the template and its parts, a repeated kind counted', () => {
  const insertion = (/** @type {string} */ label, /** @type {string[]} */ types) => /** @type {any} */ ({
    label, blockIds: types.map((_, i) => `b${i}`),
    state: { section: { blocks: types.map((type, i) => ({ id: `b${i}`, type })) } },
  });
  assert.equal(addedSaid(insertion('Inserted Heading', ['heading'])), 'Added Heading.');
  assert.equal(addedSaid(insertion('Inserted Metric strip', ['metric', 'metric', 'metric'])),
    'Added Metric strip: 3 metrics.');
  assert.equal(addedSaid(insertion('Inserted Split feature', ['heading', 'paragraph', 'figure'])),
    'Added Split feature: heading, paragraph, image.');
});
