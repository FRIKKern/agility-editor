// Wide and phone share one reading order. A move in either says that the other page follows, after a key and after a
// drag, in the one note. A phone with an order of its own doesn't follow, and nothing says that it does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { reorderArticle } from '../canvas/article-flow.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

const OTHER = { wide: 'The phone page follows.', compact: 'The wide page follows.' };
const FOLLOWS = /page follows/;
const NAMES = { h1: /^Moved Heading “[^”]+”\. Block 3 of 4\. /,
  part: /^Moved Heading “[^”]+” and 1 more block\. Blocks 2 and 3 of 4\. / };

function open(frame, page = startPage(), attrs = {}) {
  const { el, doc, details } = mount({ frame, ...attrs }, page);
  const block = id => /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${id}"]`));
  const canvas = /** @type {HTMLElement} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const choose = ids => { el.select(ids); block(ids[0]).focus(); };
  return {
    el, doc, details, block, canvas, choose,
    note: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '',
    order: () => el.section.blocks.map(b => b.id).join(),
    key(key, times = 1) {
      for (let i = 0; i < times; i++) dispatchFrom(doc.activeElement, 'keydown', { key, altKey: true });
      dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false });
    },
    /** Drags the heading, and all that is chosen with it, to the picture's place. */
    drag(dx = 0, dy = 200) {
      const tops = [0, 90, 166, 366, 420];
      doc.defaultView.getComputedStyle = () => ({
        gridTemplateColumns: '30px '.repeat(Number(canvas.dataset.cols)), gridTemplateRows: '30px '.repeat(14),
        borderLeftWidth: '0px', borderTopWidth: '0px',
      });
      let held;
      Object.assign(canvas, {
        getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: n => { held = n; },
        hasPointerCapture: n => held === n, releasePointerCapture: () => { held = null; },
      });
      el.section.blocks.forEach(({ id }, i) => Object.assign(block(id), {
        getBoundingClientRect: () => ({ left: 0, top: tops[i], width: 240, height: tops[i + 1] - tops[i] }),
      }));
      const pointer = (type, target, x, y) => dispatchFrom(target, type,
        { isPrimary: true, button: 0, pointerId: 7, clientX: x, clientY: y, shiftKey: false });
      pointer('pointerdown', block('h1'), 100, 40);
      pointer('pointermove', canvas, 100 + dx, 40 + dy);
      pointer('pointerup', canvas, 100 + dx, 40 + dy);
    },
  };
}

/** A phone where the action stands above the picture, by hand. */
function ownOrder() {
  const page = startPage(), { img, a1 } = page.layout.frames.compact.places;
  page.layout.compactOrder = 'separate';
  [a1.area, img.area] = [[6, 1, 8, 9], [8, 1, 14, 9]];
  return page;
}

for (const frame of ['wide', 'compact']) {
  for (const [what, ids, order] of /** @type {const} */ ([
    ['one block', ['h1'], 'p1,img,h1,a1'], ['two blocks', ['h1', 'p1'], 'img,h1,p1,a1'],
  ])) {
    const name = ids.length > 1 ? NAMES.part : NAMES.h1;
    for (const way of ['key', 'drag']) {
      test(`${frame}, ${what}, ${way}: the note says once that the other page follows`, () => {
        const page = open(frame);
        page.choose([...ids]);
        if (way === 'key') page.key('ArrowDown', ids.length > 1 ? 1 : 2);
        else page.drag();
        assert.equal(page.order(), order);
        assert.match(page.note(), name);
        assert.ok(page.note().endsWith('of 4. ' + OTHER[frame]), page.note());
        assert.equal(page.note().match(/follows/g).length, 1);
        assert.equal(page.el.querySelectorAll('[data-slot="agility-key-note"]').length, 1);
        const moved = page.note().slice(0, page.note().indexOf('.')).replace(/^Moved/, 'moved');
        assert.ok(page.el.undo());
        assert.equal(page.note(), `Undid: ${moved}.`);
        assert.ok(page.el.redo());
        assert.equal(page.note(), `Redid: ${moved}.`);
      });
    }
  }
}

test('a phone with its own order does not follow, and a key and a drag say so', () => {
  const same = startPage();
  same.layout.compactOrder = 'separate';
  for (const make of [ownOrder, () => structuredClone(same)]) {
    const keyed = open('wide', make());
    keyed.choose(['h1']);
    keyed.key('ArrowDown');
    assert.match(keyed.note(), /^Moved Heading “[^”]+”\. Block 2 of 4\. The phone page stays as it was\.$/);
    const dragged = open('wide', make());
    dragged.choose(['h1']);
    dragged.drag();
    assert.equal(dragged.order(), 'p1,img,h1,a1');
    assert.match(dragged.note(), /^Moved .+ The phone page stays as it was\.$/);
    const phone = open('compact', make());
    phone.choose(['h1']);
    phone.key('ArrowDown');
    assert.equal(phone.order(), 'h1,p1,img,a1', 'a free layout: nothing else moves');
    assert.doesNotMatch(phone.note(), FOLLOWS);
  }
});

test('a phone composed with a picture under the words stays, and a move made on it changes the wide page', () => {
  const composed = frame => {
    const page = startPage();
    page.layout.frames.compact.places.a1.area = [10, 1, 12, 9];
    return open(frame, page);
  };
  const wide = composed('wide');
  wide.choose(['p1']);
  wide.key('ArrowDown');
  assert.match(wide.note(), /^Moved Paragraph .+\. Block 3 of 4\. The phone page stays as it was\.$/);
  for (const way of ['key', 'drag']) {
    const phone = composed('compact'), { compact } = phone.el.section.layout.frames;
    phone.choose(['h1']);
    if (way === 'key') phone.key('ArrowDown', 2); else phone.drag();
    assert.equal(phone.order(), 'p1,img,h1,a1');
    assert.deepEqual(phone.el.section.layout.frames.compact, compact);
    assert.match(phone.note(), NAMES.h1);
    assert.ok(phone.note().endsWith(OTHER.compact), way);
  }
});

test('a block without a place of its own on the phone: moved past it and back, the phone stays', () => {
  const page = startPage();
  delete page.layout.frames.compact.places.a1;
  const { el, choose, key, note, order } = open('wide', page), { compact } = el.section.layout.frames;
  choose(['img']);
  for (const [arrow, now] of [['ArrowDown', 'h1,p1,a1,img'], ['ArrowUp', 'h1,p1,img,a1']]) {
    key(arrow);
    assert.equal(order(), now);
    assert.deepEqual(el.section.layout.frames.compact, compact);
    assert.match(note(), /^Moved Image .+\. Block [34] of 4\. The phone page stays as it was\.$/);
  }
});

test('a phone without saved places follows', () => {
  const page = startPage();
  page.layout.frames.compact = { cols: 8 };
  const { choose, key, note } = open('wide', page);
  choose(['h1']);
  key('ArrowDown');
  assert.ok(note().endsWith(OTHER.wide), note());
});

test('sideways, in the note after a key and after a drag, only this page moves', () => {
  const keyed = open('wide');
  keyed.choose(['h1']);
  keyed.key('ArrowRight');
  assert.doesNotMatch(keyed.note(), FOLLOWS);
  const dragged = open('wide');
  dragged.choose(['h1']);
  dragged.drag(90, 0);
  assert.equal(dragged.el.section.layout.frames.wide.places.h1.area[1], 8);
  assert.doesNotMatch(dragged.note(), FOLLOWS);
});

test('a drag after a key move says where the block is now, not where the key left it', () => {
  const page = open('wide');
  page.choose(['h1']);
  page.key('ArrowDown');
  page.key('ArrowUp');
  assert.match(page.note(), /Block 1 of 4\./);
  page.drag();
  assert.match(page.note(), NAMES.h1);
});

for (const [answer, words] of /** @type {const} */ ([
  ['accepted', /^Moved .+ The phone page follows\.$/],
  ['refused', /^Could not move Heading “[^”]+” and 1 more block\. Declined$/],
])) {
  test('a slow save that is ' + answer + ': nothing is said before the answer', async () => {
    const page = open('wide', startPage(), { contract: '0.2' });
    /** @type {any} */ let done;
    page.el.accept = () => new Promise((yes, no) => {
      done = () => answer === 'accepted' ? yes({ rev: '2', field_revs: {} }) : no(new Error('Declined'));
    });
    page.choose(['h1', 'p1']);
    page.drag();
    assert.equal(page.note(), '');
    // Another choice meanwhile. The words are about the blocks that were moved.
    page.choose(['a1']);
    done();
    await setImmediate();
    assert.match(page.note(), words);
    if (answer === 'accepted') assert.match(page.note(), NAMES.part);
  });
}

test('a layout changed during a slow save: the move is told once, for the page it was made on', async () => {
  for (const way of ['key', 'drag']) {
    const page = open('wide', startPage(), { contract: '0.2' });
    /** @type {any} */ let done;
    page.el.accept = () => new Promise(yes => { done = () => yes({ rev: '2', field_revs: {} }); });
    page.choose(['h1']);
    if (way === 'key') page.key('ArrowDown'); else page.drag();
    page.el.frame = 'compact';
    const told = [], note = page.el.querySelector('[data-slot="agility-key-note"]');
    let text = note.textContent;
    Object.defineProperty(note, 'textContent', { get: () => text, set: value => {
      text = value;
      if (value) told.push(value);
    } });
    done();
    await setImmediate();
    assert.equal(told.length, 1, way + ': ' + told.join(' | '));
    assert.ok(told[0].endsWith(OTHER.wide), told[0]);
  }
});

test('a move by the host adds no note, wherever the focus is', () => {
  const label = 'Moved Heading “Welcome”';
  for (const focus of ['', 'h1', 'a1']) {
    const { el, order, note, choose } = open('wide');
    if (focus) choose([focus]);
    assert.ok(el.apply(reorderArticle(el.section, ['h1'], 2), label));
    assert.equal(order(), 'p1,img,h1,a1');
    assert.equal(note(), '', 'focus: ' + focus);
  }
  const { el, choose, note } = open('wide');
  choose(['h1']);
  el.apply({ op: 'move-block', section: 's1', id: 'h1', to: 0 }, label);
  assert.equal(note(), '', 'a move that changes nothing');
});
