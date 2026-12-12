import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { createController } from './controller.js';
import { sayKey, syncKeyNote } from './key-note.js';
import { moveSaid } from './move-said.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const space = { key: ' ' };
const altDown = { key: 'ArrowDown', altKey: true };
const P = 'Paragraph “Start with a shape. See how it fits on a wide…”';
const OVERLAP = /Overlaps Action “Return to the top”: one hides part of the other\.$/;

/** The M1 page in its wide frame with the paragraph selected; `said` is everything the editor says, in order. */
function mount(frame = 'wide') {
  /** @type {string[]} */ const said = [];
  const ctrl = createController({
    getFrame: () => frame, isReadOnly: () => false,
    onRender() {}, onSyncChrome() {}, onSyncSelection() {}, onFocusSelected() {}, onEmit() {},
    onSay: (text) => said.push(text),
  });
  ctrl.setSection(createM1Page());
  ctrl.select(['p1']);
  return { ctrl, said };
}

const area = (/** @type {ReturnType<typeof mount>['ctrl']} */ ctrl, /** @type {string} */ id) =>
  ctrl.section.layout.frames.wide.places[id].area;

test('Space lift, each arrow and the drop are said, and the drop lands where the words said', () => {
  const { ctrl, said } = mount();
  assert.equal(ctrl.handleKey(space), true);
  assert.deepEqual(said, [`Lifted ${P}. Arrows move, Space drops, Escape puts back`]);
  ctrl.handleKey({ key: 'ArrowRight' });
  ctrl.handleKey({ key: 'ArrowRight' });
  assert.deepEqual(said.slice(1), ['Row 4, column 3.', 'Row 4, column 4.']);
  ctrl.handleKey(space);
  assert.equal(said.at(-1), `Dropped ${P}`);
  assert.deepEqual(area(ctrl, 'p1'), [4, 4, 7, 14]);
});

test('Escape says the block is put back, where it started', () => {
  const { ctrl, said } = mount();
  ctrl.handleKey(space);
  ctrl.handleKey({ key: 'ArrowDown' });
  ctrl.handleKey({ key: 'Escape' });
  assert.deepEqual(said.slice(1), ['Row 5, column 2.', `${P} put back`]);
  assert.deepEqual(area(ctrl, 'p1'), [4, 2, 7, 12]);
});

test('Alt+Down onto another block says the overlap when it happens, and the move stands as with a mouse drag', () => {
  const { ctrl, said } = mount();
  ctrl.handleKey(altDown);
  assert.deepEqual(said, ['Row 5, column 2.'], 'one row down still clears the action');
  ctrl.handleKey(altDown);
  assert.equal(said.length, 2);
  assert.match(said[1], /^Row 6, column 2\. /);
  assert.match(said[1], OVERLAP);
  ctrl.finishKeyRun();
  assert.deepEqual(area(ctrl, 'p1'), [6, 2, 9, 12]);
});

test('a lifted move onto another block says the overlap too, and a resize says its size', () => {
  const { ctrl, said } = mount();
  ctrl.handleKey(space);
  ctrl.handleKey({ key: 'ArrowDown' });
  ctrl.handleKey({ key: 'ArrowDown' });
  assert.match(said.at(-1) ?? '', OVERLAP);
  ctrl.handleKey(space);
  said.length = 0;
  ctrl.handleKey({ key: 'ArrowLeft', shiftKey: true });
  assert.deepEqual(said, ['9 columns wide, 3 rows tall.'], 'a resize that keeps the overlap does not say it again');
});

// Window 8 (PR 487) left out 4: moving a block past others said "Overlaps …" on every key until it was clear.
test('moved past three blocks, the overlap is said once as it begins and once as it ends', () => {
  const { ctrl, said } = mount('compact');
  ctrl.select(['h1']);
  for (let i = 0; i < 13; i++) ctrl.handleKey(altDown);
  assert.equal(said.length, 13, 'each key still says where the block is');
  const overlaps = said.flatMap((text, i) => {
    const words = text.replace(/^Row \d+, column 1\.\s*/, '');
    return words ? [`${i + 1} ${words}`] : [];
  });
  assert.deepEqual(overlaps, [
    `1 Overlaps ${P}: one hides part of the other.`,
    '13 No longer overlaps Action “Return to the top”.',
  ]);
});

test('an overlap begun on two blocks names both; moving between blocks says nothing until it is clear', () => {
  const at = (/** @type {[number, number, number, number]} */ img) => {
    const section = createM1Page();
    section.layout.frames.wide.places.img.area = img;
    return section;
  };
  const [clear, onTwo, onOne] = [at([4, 14, 8, 22]), at([4, 4, 10, 12]), at([7, 4, 10, 12])];
  assert.equal(moveSaid(onTwo, 'wide', ['img'], false, undefined, clear), `Row 4, column 4. Overlaps ${P} and `
    + 'Action “Return to the top”: one hides part of the other.');
  assert.equal(moveSaid(onOne, 'wide', ['img'], false, undefined, onTwo), 'Row 7, column 4.');
  assert.equal(moveSaid(onOne, 'wide', ['img'], true, undefined, onOne), '8 columns wide, 3 rows tall.');
  assert.equal(moveSaid(clear, 'wide', ['img'], false, undefined, onOne),
    'Row 4, column 14. No longer overlaps Action “Return to the top”.');
});

test('a key with nowhere to go says nothing', () => {
  const { ctrl, said } = mount();
  ctrl.select(['h1']);
  ctrl.handleKey({ key: 'ArrowUp', altKey: true });
  assert.deepEqual(said, []);
});

test('the key note is a polite status after the canvas, shown while it has words, emptied by a new selection', () => {
  const { window } = new JSDOM('<main><div data-slot="agility-canvas"></div></main>');
  try {
    const canvas = /** @type {HTMLElement} */ (window.document.querySelector('[data-slot=agility-canvas]'));
    syncKeyNote(canvas, ['p1']);
    const note = /** @type {HTMLElement} */ (canvas.nextElementSibling);
    assert.equal(note.dataset.slot, 'agility-key-note');
    assert.equal(note.getAttribute('role'), 'status');
    assert.equal(note.textContent, '');
    assert.equal(note.style.position, 'absolute', 'empty, it takes no room');

    sayKey(canvas, 'Row 6, column 2. Overlaps Action “Return to the top”: one hides part of the other.');
    assert.match(note.textContent ?? '', OVERLAP);
    assert.equal(note.style.position, 'fixed');
    assert.match(note.style.top, /^\d+px$/, 'placed by its top edge in the window');

    syncKeyNote(canvas, ['p1']);
    assert.match(note.textContent ?? '', OVERLAP, 'the same selection keeps the words');
    syncKeyNote(canvas, ['h1']);
    assert.equal(note.textContent, '');
    assert.equal(note.style.position, 'absolute');

    sayKey(canvas, 'Row 1, column 1.');
    assert.equal(note.style.pointerEvents, 'none', 'presses reach what the note covers');
    canvas.dispatchEvent(new window.FocusEvent('focusout', { relatedTarget: null }));
    assert.equal(note.textContent, 'Row 1, column 1.', 'a blur to nowhere, as a re-render makes, keeps the words');
    const outside = window.document.createElement('div');
    outside.tabIndex = 0;
    window.document.body.append(outside);
    canvas.dispatchEvent(new window.FocusEvent('focusout', { relatedTarget: outside }));
    assert.equal(note.textContent, '', 'focus on something outside the canvas ends them');
  } finally {
    window.close();
  }
});

test('the key note sits above a host sheet, beside the focus rather than over it, and clear of other controls', () => {
  const { window } = new JSDOM('<main><div data-slot="agility-canvas"></div></main><aside></aside>');
  try {
    const { document } = window;
    const canvas = /** @type {HTMLElement} */ (document.querySelector('[data-slot=agility-canvas]'));
    const sheet = /** @type {HTMLElement} */ (document.querySelector('aside'));
    sheet.style.position = 'sticky';
    const rect = (top, bottom) => /** @type {DOMRect} */ ({ top, bottom, left: 16, right: 374, width: 358,
      height: bottom - top });
    sheet.getBoundingClientRect = () => rect(500, 768);
    canvas.getBoundingClientRect = () => rect(100, 160);
    document.elementsFromPoint = (x, y) => (y > 500 ? [sheet, document.body] : [canvas, document.body]);
    syncKeyNote(canvas, ['p1']);
    const note = /** @type {HTMLElement} */ (canvas.nextElementSibling);
    note.getBoundingClientRect = () => rect(700, 750);
    const at = () => [note.style.top, note.style.bottom];

    sayKey(canvas, 'Row 4, column 1.');
    assert.deepEqual(at(), ['434px', 'auto'], 'above the sheet (top 500), with a 16 px gap, 50 px tall');

    canvas.tabIndex = 0;
    canvas.focus();
    canvas.getBoundingClientRect = () => rect(420, 480);
    sayKey(canvas, 'Row 5, column 1.');
    assert.deepEqual(at(), ['354px', 'auto'], 'the focused element stays in view: the words go just above it');
    canvas.getBoundingClientRect = () => rect(200, 260);
    syncKeyNote(canvas, ['p1']);
    assert.deepEqual(at(), ['434px', 'auto'], 'a render that moves the focus places the words again');
    canvas.getBoundingClientRect = () => rect(420, 480);
    window.dispatchEvent(new window.Event('scroll'));
    assert.deepEqual(at(), ['354px', 'auto'], 'and so does a scroll');

    const control = document.createElement('div');
    control.tabIndex = 0;
    control.getBoundingClientRect = () => rect(340, 370);
    document.body.append(control);
    sayKey(canvas, 'Row 6, column 1.');
    assert.deepEqual(at(), ['16px', 'auto'], 'a control there too: the words go to the top');
  } finally {
    window.close();
  }
});

test('the key note keeps clear of the canvas\'s words too, in a gap between them, and reads past a hidden name', () => {
  const { window } = new JSDOM('<main><div data-slot="agility-canvas"><h1>Welcome</h1><span>Image</span>'
    + '<p>A study in simple shapes.</p></div></main><aside></aside>');
  try {
    const { document } = window;
    const canvas = /** @type {HTMLElement} */ (document.querySelector('[data-slot=agility-canvas]'));
    const sheet = /** @type {HTMLElement} */ (document.querySelector('aside'));
    sheet.style.position = 'sticky';
    const rect = (top, bottom, width = 358) => /** @type {DOMRect} */ ({ top, bottom, left: 16, right: 16 + width,
      width, height: bottom - top });
    sheet.getBoundingClientRect = () => rect(500, 768);
    canvas.getBoundingClientRect = () => rect(0, 500);
    /** @type {Record<string, DOMRect>} */
    const at = { H1: rect(20, 40), SPAN: rect(400, 401, 1), P: rect(440, 460) };
    for (const el of canvas.children) el.getBoundingClientRect = () => at[el.tagName];
    // Each run of words sits in its element's box.
    window.Range.prototype.getClientRects = function () {
      return [this.startContainer.parentElement.getBoundingClientRect()];
    };
    document.elementsFromPoint = (x, y) => (y > 500 ? [sheet, document.body] : [canvas, document.body]);
    syncKeyNote(canvas, ['p1']);
    const note = /** @type {HTMLElement} */ (canvas.nextElementSibling);
    note.getBoundingClientRect = () => rect(700, 750);

    sayKey(canvas, '⌘Enter saves your words, Enter starts a new line, Esc cancels.');
    // Above the sheet (434) is over the caption and the window's top (16) over the heading: the gap just above the
    // caption is clear. The hidden name, a pixel square at 400, is not words to keep clear of.
    assert.deepEqual([note.style.top, note.style.bottom], ['382px', 'auto']);

    at.P = rect(60, 480);
    sayKey(canvas, 'Row 1, column 1.');
    assert.deepEqual([note.style.top, note.style.bottom], ['434px', 'auto'], 'no gap is clear: above the sheet');
  } finally {
    window.close();
  }
});
