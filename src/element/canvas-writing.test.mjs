import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page, dispatchFrom, editing, field, flush, key, mount, node } from './text-edit-harness.mjs';

const input = (el, id) => node(el, id).querySelector('[data-slot="agility-text"]');
const end = (area, text) => {
  area.value = text;
  area.setSelectionRange(text.length, text.length);
};
const press = (target, type, x = 50) => dispatchFrom(target, type, {
  isPrimary: true, button: 0, pointerId: 1, clientX: x, clientY: 120,
});
function click(target) {
  for (const type of ['pointerdown', 'pointerup', 'click']) press(target, type);
}
function pageWith(type, text) {
  const page = createM1Page();
  page.blocks[1] = { id: 'p1', type, text, attribution: 'Writer' };
  return page;
}

for (const type of ['heading', 'paragraph', 'quote', 'pullquote', 'eyebrow', 'text', 'callout']) {
  test(`one click edits the ${type} in place, with its own accessible name and caret`, () => {
    const heading = type === 'heading', id = heading ? 'h1' : 'p1';
    const { el, doc } = mount({}, heading ? createM1Page() : pageWith(type, 'Words'));
    const content = node(el, id).firstElementChild;
    click(content.localName === 'blockquote' ? content.firstElementChild : content);
    const area = input(el, id);
    assert.ok(area);
    assert.equal(doc.activeElement, area);
    assert.match(area.getAttribute('aria-label'), /.+ text$/);
    assert.match(area.getAttribute('aria-keyshortcuts'), /Escape/);
    assert.equal(area.value, heading ? 'Welcome' : 'Words');
    if (type === 'quote') assert.equal(content.childNodes[1].localName, 'footer');
    area.value = 'Revised';
    key(area, 'Escape');
    assert.equal(field(el, id, heading ? 'heading' : 'text'), 'Revised');
    if (type === 'quote') assert.equal(field(el, id, 'attribution'), 'Writer');
  });
}

test('keyboard entry on the quote stays on the canvas and Esc keeps the draft in one undo step', () => {
  const { el, doc } = mount({}, pageWith('quote', 'Earlier'));
  let requests = 0;
  node(el, 'p1').addEventListener('bp-agility:edit-block', () => requests++);
  el.focusBlock('p1');
  key(doc.activeElement, 'Enter');
  const area = input(el, 'p1');
  assert.ok(area);
  assert.equal(requests, 0);
  area.value = 'One';
  dispatchFrom(area, 'input');
  area.value = 'One more';
  assert.ok(key(area, 'Escape').defaultPrevented);
  assert.equal(field(el, 'p1', 'text'), 'One more');
  assert.equal(doc.activeElement, node(el, 'p1'));
  assert.ok(el.undo());
  assert.equal(field(el, 'p1', 'text'), 'Earlier');
  assert.equal(el.undo(), false);
});

test('Enter appends a placed paragraph, transfers the caret, and undoes with the words as one gesture', () => {
  const { el, area, doc, details } = editing('p1');
  const before = el.section;
  end(area, 'First');
  assert.ok(key(area, 'Enter').defaultPrevented);
  const { blocks, layout } = el.section;
  const next = blocks[2];
  assert.equal(blocks[1].text, 'First');
  assert.equal(next.type, 'paragraph');
  assert.equal(next.text, '');
  assert.equal(blocks[3].id, 'img');
  assert.deepEqual(el.selected, [next.id]);
  assert.equal(doc.activeElement, input(el, next.id));
  assert.equal(input(el, next.id).selectionStart, 0);
  for (const frame of Object.values(layout.frames)) {
    const [row, start, bottom, finish] = frame.places[next.id].area;
    const [, left, end, right] = frame.places.p1.area;
    assert.deepEqual([row, start, finish], [end, left, right]);
    assert.ok(bottom > row);
  }
  assert.deepEqual(layout.frames.wide.places.img, before.layout.frames.wide.places.img);
  assert.deepEqual(layout.frames.compact.places.img.focal, before.layout.frames.compact.places.img.focal);
  assert.equal(details('ops').length, 1);
  key(doc.activeElement, 'Escape');
  assert.ok(el.undo());
  assert.deepEqual(el.section, before);
  assert.equal(el.undo(), false);
});

test('Shift+Enter stays native and the line break survives Escape and repaint', () => {
  const { el, area } = editing('p1');
  end(area, 'First');
  assert.equal(key(area, 'Enter', { shiftKey: true }).defaultPrevented, false);
  end(area, 'First\nSecond');
  key(area, 'Escape');
  assert.equal(field(el, 'p1', 'text'), 'First\nSecond');
  assert.match(node(el, 'p1').firstElementChild.getAttribute('style'), /white-space:\s*pre-line/);
  assert.equal(el.section.blocks.length, 4);
});

test('Backspace in an empty paragraph removes just it and resumes at the previous end', () => {
  const page = pageWith('paragraph', '');
  page.blocks[0] = { type: 'paragraph', id: 'h1', text: 'Earlier' };
  const { el, area, doc } = editing('p1', page);
  assert.ok(key(area, 'Backspace').defaultPrevented);
  assert.equal(el.section.blocks.some(({ id }) => id === 'p1'), false);
  const previous = input(el, 'h1');
  assert.equal(doc.activeElement, previous);
  assert.deepEqual([previous.selectionStart, previous.selectionEnd], [7, 7]);
  key(previous, 'Escape');
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('switching by click commits the old box and leaves the new one focused across repaint', async () => {
  const { el, doc, area } = editing('h1');
  area.value = 'Revised';
  const target = node(el, 'p1').firstElementChild;
  press(target, 'pointerdown');
  await Promise.resolve();
  press(target, 'pointerup');
  press(target, 'click');
  await flush();
  assert.equal(field(el, 'h1', 'heading'), 'Revised');
  assert.ok(input(el, 'p1'));
  assert.equal(doc.activeElement, input(el, 'p1'));
});

function draggable() {
  const page = mount({}, pageWith('quote', 'Earlier'));
  const { el, doc } = page;
  const canvas = /** @type {any} */ (el.querySelector('[data-slot="agility-canvas"]'));
  doc.defaultView.getComputedStyle = () => ({
    gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px '.repeat(10),
  });
  let captured, captures = 0;
  Object.assign(canvas, {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: (id) => { captured = id; captures++; },
    hasPointerCapture: (id) => captured === id,
    releasePointerCapture: () => { captured = undefined; },
  });
  el.focusBlock('p1');
  const block = node(el, 'p1');
  block.getBoundingClientRect = () => ({ left: 30, top: 90, width: 300, height: 90 });
  return { ...page, canvas, block, captures: () => captures };
}

test('double-clicking a quote with pointer movement cannot start a drag or post a move', () => {
  const { el, block, canvas, captures, details } = draggable();
  const text = block.firstElementChild.firstElementChild;
  press(text, 'pointerdown');
  press(canvas, 'pointermove', 110);
  press(canvas, 'pointerup', 110);
  assert.equal(captures(), 0);
  press(text, 'click');
  const area = input(el, 'p1');
  assert.ok(area);
  click(area);
  press(area, 'dblclick');
  assert.equal(input(el, 'p1'), area);
  assert.equal(captures(), 0);
  assert.deepEqual(details('ops'), []);
});

test('the quote move handle still drags, without opening the text editor', () => {
  const { el, block, canvas, captures, details } = draggable();
  const grip = block.querySelector('[data-move]');
  assert.ok(grip);
  press(grip, 'pointerdown');
  assert.equal(captures(), 1);
  press(canvas, 'pointermove', 110);
  press(canvas, 'pointerup', 110);
  assert.equal(details('ops')[0].ops[0].op, 'place');
  assert.equal(input(el, 'p1'), null);
});

test('click switches editors before the standalone save lock', async () => {
  const { el, area, doc } = editing('h1');
  area.value = 'Revised';
  el.addEventListener('bp-agility:ops', () => { el.readOnly = true; });
  const target = node(el, 'p1').firstElementChild;
  press(target, 'pointerdown');
  await Promise.resolve();
  press(target, 'pointerup');
  press(target, 'click');
  await flush();
  assert.equal(el.readOnly, true);
  assert.ok(input(el, 'p1'));
  assert.equal(doc.activeElement, input(el, 'p1'));
});

test('a host refusing Esc leaves the exact draft editable without a history entry', async () => {
  const { el, area, doc } = editing('h1');
  el.accept = () => Promise.reject(new Error('Try again'));
  area.value = '  Keep this draft  ';
  key(area, 'Escape');
  await flush();
  const retry = input(el, 'h1');
  assert.ok(retry);
  assert.equal(retry.value, area.value);
  assert.equal(doc.activeElement, retry);
  assert.equal(retry.readOnly, false);
  assert.equal(el.undo(), false);
});

test('repeated paragraphs keep their reading order and their places through undo and redo', () => {
  const { el, area, doc } = editing('p1');
  end(area, 'One');
  key(area, 'Enter');
  const second = input(el, el.selected[0]);
  end(second, 'Two');
  key(second, 'Enter');
  const third = input(el, el.selected[0]);
  end(third, 'Three');
  key(third, 'Escape');
  const finished = el.section;
  assert.deepEqual(finished.blocks.slice(1, 4).map((b) => b.text), ['One', 'Two', 'Three']);
  assert.equal(doc.activeElement, node(el, finished.blocks[3].id));
  for (let i = 0; i < 3; i++) assert.ok(el.undo());
  assert.deepEqual(el.section, createM1Page());
  for (let i = 0; i < 3; i++) assert.ok(el.redo());
  assert.deepEqual(el.section, finished);
});

test('IME, a range, a mid-paragraph caret and Backspace in the first block stay native', () => {
  const { area, details } = editing('p1');
  end(area, 'Words');
  for (const props of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }]) {
    assert.equal(key(area, 'Enter', props).defaultPrevented, false);
  }
  for (const [from, to] of [[0, 5], [3, 3]]) {
    area.setSelectionRange(from, to);
    assert.equal(key(area, 'Enter').defaultPrevented, false);
    assert.equal(key(area, 'Backspace').defaultPrevented, false);
  }
  assert.deepEqual(details('ops'), []);
  const page = createM1Page();
  page.blocks[0] = { id: 'h1', type: 'paragraph', text: '' };
  const first = editing('h1', page);
  assert.equal(key(first.area, 'Backspace').defaultPrevented, false);
  assert.deepEqual(first.el.section, page);
});

test('a click on the block around an empty paragraph also puts the caret in it without capture', () => {
  const { el, doc } = mount({}, pageWith('paragraph', ''));
  click(node(el, 'p1'));
  const area = input(el, 'p1');
  assert.ok(area);
  assert.equal(doc.activeElement, area);
  assert.equal(area.selectionStart, 0);
});

test('caret lands at the clicked character and starter words stay selected for replacement', () => {
  const { el, doc } = mount({}, pageWith('paragraph', 'Some text'));
  const line = node(el, 'p1').firstElementChild;
  Object.assign(doc, { caretPositionFromPoint: () => ({ offsetNode: { parentNode: line }, offset: 4 }) });
  click(line);
  const area = input(el, 'p1');
  assert.deepEqual([area.selectionStart, area.selectionEnd], [4, 4]);
  const starter = mount({}, pageWith('quote', 'Add a quotation'));
  click(node(starter.el, 'p1').firstElementChild);
  const quote = input(starter.el, 'p1');
  assert.deepEqual([quote.selectionStart, quote.selectionEnd], [0, quote.value.length]);
});

test('a rich or bound quote never opens in a plain text box', () => {
  for (const text of [[{ text: 'Rich', marks: ['strong'] }], 'Bound']) {
    const page = pageWith('quote', text);
    if (text === 'Bound') page.blocks[1].binding = { field: 'title' };
    const { el, details } = mount({}, page);
    click(node(el, 'p1').firstElementChild);
    assert.equal(input(el, 'p1'), null);
    assert.deepEqual(details('ops'), []);
  }
});
