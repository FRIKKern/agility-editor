// A resize may need space. A reading-order move must never transfer an overlap to a different pair.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

const notice = '[data-slot="agility-compact-order"]';
const places = el => el.section.layout.frames.compact.places;
const ids = el => el.section.blocks.map(block => block.id);

function press(el, id, key, resize = false) {
  el.focusBlock(id);
  const node = () => el.querySelector(`[data-block-id="${id}"]`);
  assert.ok(dispatchFrom(node(), 'keydown', { key, altKey: !resize, shiftKey: resize }).defaultPrevented);
  dispatchFrom(node(), 'keyup', { key: resize ? 'Shift' : 'Alt' });
}

for (const frame of ['wide', 'compact']) {
  for (const extra of [1, 2]) {
    test(frame + ': move a taller picture above the paragraph without covering the action, +' + extra, () => {
      const { el, details } = mount({ frame: 'compact' }, startPage());
      for (let i = 0; i < extra; i++) press(el, 'img', 'ArrowDown', true);
      const resized = el.section;
      assert.deepEqual(places(el).img.area, [6, 1, 12 + extra, 9]);
      el.frame = frame;
      press(el, 'img', 'ArrowUp');
      assert.deepEqual(ids(el), ['h1', 'img', 'p1', 'a1']);
      const { img, p1, a1 } = places(el);
      assert.deepEqual(img.area, [3, 1, 9 + extra, 9]);
      assert.deepEqual(p1.area, [9 + extra, 1, 12 + extra, 9]);
      assert.deepEqual(a1.area, [12 + extra, 1, 14 + extra, 9]);
      assert.equal(el.querySelector(notice), null);
      assert.equal(details('ops').length, extra + 1);
      const moved = el.section;
      assert.ok(el.undo());
      assert.deepEqual(el.section, resized);
      assert.ok(el.redo());
      assert.deepEqual(el.section, moved);
      const reopened = mount({ frame }, JSON.parse(JSON.stringify(moved))).el;
      press(reopened, 'img', 'ArrowDown');
      assert.deepEqual(reopened.section, resized);
    });
  }

  test(frame + ': moving a taller heading down and up leaves the paragraph clear of the image', () => {
    const initial = startPage();
    const { el } = mount({ frame: 'compact' }, initial);
    press(el, 'h1', 'ArrowDown', true);
    const resized = el.section;
    el.frame = frame;
    press(el, 'h1', 'ArrowDown');
    assert.deepEqual(ids(el), ['p1', 'h1', 'img', 'a1']);
    assert.ok(places(el).h1.area[2] <= places(el).img.area[0]);
    press(el, 'h1', 'ArrowUp');
    assert.deepEqual(el.section, resized);
    assert.ok(places(el).p1.area[2] <= places(el).img.area[0]);
    assert.ok(el.undo());
    assert.ok(el.undo());
    assert.ok(el.undo());
    assert.deepEqual(el.section, initial);
  });

  for (const layer of [0, 2]) {
    test(frame + ': crossing a picture with an action over it keeps the composition on layer ' + layer, () => {
      const page = startPage();
      const compact = page.layout.frames.compact;
      compact.places.a1 = { area: [10, 1, 12, 9], ...(layer ? { z: layer } : {}) };
      const { el, details } = mount({ frame }, page);
      press(el, 'p1', 'ArrowDown');
      assert.deepEqual(ids(el), ['h1', 'img', 'p1', 'a1']);
      assert.deepEqual(el.section.layout.frames.compact, compact);
      assert.deepEqual(details('ops')[0].ops.filter(op => op.frame === 'compact'), []);
      for (const view of ['wide', 'compact']) {
        el.frame = view;
        assert.ok(el.querySelector(notice));
        assert.ok(el.querySelector('[aria-label="Follow article order"]'));
      }
      el.frame = frame;
      press(el, 'p1', 'ArrowUp');
      assert.deepEqual(el.section, page);
      assert.equal(el.querySelector(notice), null);
    });
  }

  for (const bottom of [13, 14]) {
    test(frame + ': saved picture ending at ' + bottom + ' keeps the action at row 12', () => {
      const page = startPage();
      const compact = page.layout.frames.compact;
      compact.places.img.area[2] = bottom;
      const { el } = mount({ frame }, page);
      press(el, 'img', 'ArrowUp');
      assert.deepEqual(ids(el), ['h1', 'img', 'p1', 'a1']);
      assert.deepEqual(el.section.layout.frames.compact, compact);
      assert.ok(el.querySelector(notice));
      assert.ok(el.undo());
      assert.deepEqual(el.section, page);
    });
  }
}

test('a resize uses the available gap first and translates the whole remaining stack by just the deficit', () => {
  const page = startPage();
  const { p1, img, a1 } = page.layout.frames.compact.places;
  p1.area = [4, 1, 7, 9];
  img.area = [9, 2, 15, 8];
  img.z = 3;
  a1.area = [18, 1, 20, 9];
  const { el } = mount({ frame: 'compact' }, page);
  press(el, 'h1', 'ArrowDown', true);
  assert.deepEqual(places(el).p1, p1);
  assert.deepEqual(places(el).img, img);
  press(el, 'h1', 'ArrowDown', true);
  assert.deepEqual(places(el).p1.area, [5, 1, 8, 9]);
  assert.deepEqual(places(el).img, { ...img, area: [10, 2, 16, 8] });
  assert.deepEqual(places(el).a1.area, [19, 1, 21, 9]);
  assert.ok(el.undo());
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

for (const frame of ['wide', 'compact']) {
  for (const overlay of [true, false]) {
    test(frame + ': moving past a ' + (overlay ? 'composed' : 'tall') + ' picture leaves a later block intact', () => {
      const page = startPage();
      const { wide, compact } = page.layout.frames;
      page.blocks.push({ id: 'tail', type: 'paragraph', text: 'After the action' });
      wide.places.tail = { area: [10, 5, 12, 21] };
      compact.places.tail = { area: [16, 1, 18, 9] };
      if (overlay) compact.places.a1.area = [10, 1, 12, 9];
      const { el } = mount({ frame: 'compact' }, page);
      if (!overlay) press(el, 'img', 'ArrowDown', true);
      const before = el.section;
      el.frame = frame;
      press(el, 'p1', 'ArrowDown');
      assert.deepEqual(ids(el), ['h1', 'img', 'p1', 'a1', 'tail']);
      assert.deepEqual(places(el).tail.area, overlay ? [16, 1, 18, 9] : [17, 1, 19, 9]);
      assert.equal(Boolean(el.querySelector(notice)), overlay);
      if (overlay) assert.deepEqual(el.section.layout.frames.compact, compact);
      else assert.deepEqual(places(el).p1.area, [10, 1, 13, 9]);
      press(el, 'p1', 'ArrowUp');
      assert.deepEqual(el.section, before);
    });
  }
}

test('held Compact resize previews the following rows and commits them with the picture once', () => {
  const page = startPage();
  const { el, details } = mount({ frame: 'compact' }, page);
  el.focusBlock('img');
  const picture = el.querySelector('[data-block-id="img"]');
  assert.ok(picture instanceof HTMLElement);
  const action = el.querySelector('[data-block-id="a1"]');
  for (const row of [13, 14]) {
    dispatchFrom(picture, 'keydown', { key: 'ArrowDown', altKey: true, shiftKey: true });
    assert.equal(action.getAttribute('data-area'), [row, 1, row + 2, 9].join(','));
    assert.equal(details('ops').length, 0);
  }
  dispatchFrom(picture, 'keyup', { key: 'Shift', altKey: true });
  assert.deepEqual(places(el).a1.area, [14, 1, 16, 9]);
  assert.equal(details('ops').length, 1);
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('an explicit place still creates an overlay, and free grids retain ordinary resize behaviour', () => {
  const page = startPage();
  const { el } = mount({ frame: 'compact' }, page);
  assert.ok(el.apply({ op: 'place', frame: 'compact', id: 'img', area: [6, 1, 13, 9] }, 'Place image'));
  assert.deepEqual(places(el).a1, page.layout.frames.compact.places.a1);
  assert.ok(el.undo());
  delete page.layout.article;
  el.section = page;
  press(el, 'img', 'ArrowDown', true);
  assert.deepEqual(places(el).img.area, [6, 1, 13, 9]);
  assert.deepEqual(places(el).a1, page.layout.frames.compact.places.a1);
});

for (const frame of ['wide', 'compact']) {
  test(frame + ': crossing an automatic row and coming back leaves no new saved place', () => {
    const page = startPage();
    delete page.layout.frames.compact.places.a1;
    const { el } = mount({ frame }, page);
    press(el, 'img', 'ArrowDown');
    assert.deepEqual(ids(el), ['h1', 'p1', 'a1', 'img']);
    assert.deepEqual(el.section.layout.frames.compact, page.layout.frames.compact);
    assert.ok(el.querySelector(notice));
    press(el, 'img', 'ArrowUp');
    assert.deepEqual(el.section, page);
    assert.equal(el.querySelector(notice), null);
  });
}

for (const legacy of [true, false]) {
  test('matching Compact by moving the picture does not opt it into following, legacy = ' + legacy, () => {
    const page = startPage();
    if (legacy) delete page.layout.compactOrder;
    const compact = page.layout.frames.compact;
    compact.places.a1.area = [6, 1, 8, 9];
    compact.places.img.area = [8, 1, 14, 9];
    const first = mount({ frame: 'wide' }, page);
    assert.ok(first.el.querySelector(notice));
    press(first.el, 'img', 'ArrowDown');
    const matched = first.el.section;
    assert.deepEqual(ids(first.el), ['h1', 'p1', 'a1', 'img']);
    assert.deepEqual(matched.layout.frames.compact, compact);
    assert.equal(first.el.querySelector(notice), null);
    assert.equal(first.details('ops').length, 1);
    assert.ok(first.el.undo());
    assert.deepEqual(first.el.section, page);
    assert.ok(first.el.redo());
    assert.deepEqual(first.el.section, matched);

    const { el, details } = mount({ frame: 'wide' }, JSON.parse(JSON.stringify(matched)));
    press(el, 'img', 'ArrowUp');
    assert.deepEqual(ids(el), ['h1', 'p1', 'img', 'a1']);
    assert.deepEqual(el.section.layout.frames, page.layout.frames);
    assert.ok(el.querySelector(notice));
    const separate = el.section;
    assert.ok(el.undo());
    assert.deepEqual(el.section, matched);
    assert.ok(el.redo());
    assert.deepEqual(el.section, separate);

    const follow = el.querySelector('[aria-label="Follow article order"]');
    dispatchFrom(/** @type {HTMLElement} */ (follow.childNodes[0]), 'click');
    assert.equal(el.querySelector(notice), null);
    assert.deepEqual(places(el).img.area, [6, 1, 12, 9]);
    const followed = el.section;
    assert.ok(el.undo());
    assert.deepEqual(el.section, separate);
    assert.ok(el.redo());
    assert.deepEqual(el.section, followed);
    const reopened = mount({ frame: 'compact' }, JSON.parse(JSON.stringify(followed))).el;
    press(reopened, 'img', 'ArrowDown');
    assert.deepEqual(ids(reopened), ['h1', 'p1', 'a1', 'img']);
    assert.deepEqual(places(reopened).img.area, [8, 1, 14, 9]);
    assert.equal(reopened.querySelector(notice), null);
    assert.deepEqual(details('error'), []);
  });
}

for (const frame of ['compact', 'wide']) {
  for (const [missing, id, down] of [['p1', 'img', 'h1,p1,a1,img'], ['img', 'h1', 'p1,h1,img,a1']]) {
    test(frame + ': an automatic ' + missing + ' keeps the next move of ' + id + ' reversible', () => {
      for (const legacy of [true, false]) {
        const page = startPage();
        if (legacy) delete page.layout.compactOrder;
        delete page.layout.frames.compact.places[missing];
        const { el, details } = mount({ frame }, page);
        press(el, id, 'ArrowDown');
        assert.equal(ids(el).join(), down);
        assert.equal(el.section.layout.compactOrder, page.layout.compactOrder);
        assert.ok(!Object.hasOwn(places(el), missing));
        assert.ok(el.querySelector(notice));
        press(el, id, 'ArrowUp');
        assert.deepEqual(el.section, page);
        assert.equal(details('ops').length, 2);
        assert.deepEqual(details('error'), []);
      }
    });
  }
}
