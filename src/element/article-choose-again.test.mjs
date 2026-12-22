// Shift+Up and Shift+Down remember only the latest choice made with the keys, and only while it stands. After Undo,
// Redo or another page they start as for blocks chosen with a click: the next block that way is added.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

function open() {
  const { el, doc } = mount({ frame: 'wide' }, startPage());
  const press = (key, props = {}) => dispatchFrom(doc.activeElement, 'keydown', { key, ...props });
  return {
    el, block: id => /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${id}"]`)),
    choose: direction => { press('Arrow' + direction, { shiftKey: true }); return el.selected.join(); },
    move(direction) {
      press('Arrow' + direction, { altKey: true });
      dispatchFrom(el, 'keyup', { key: 'Alt' });
      return el.section.blocks.map(b => b.id).join();
    },
    escape() { press('Escape'); return el.selected.join(); },
  };
}

test('after Undo and Redo the next block is added, and none is dropped', () => {
  const { el, choose, move } = open();
  el.focusBlock('h1');
  choose('Down');
  move('Down');
  assert.equal(choose('Up'), 'h1');
  for (const step of ['undo', 'redo', 'undo']) {
    assert.ok(el[step]());
    assert.equal(el.selected.join(), 'h1,p1', step);
  }
  assert.equal(choose('Down'), 'h1,p1,img');
  assert.equal(choose('Up'), 'h1,p1');
  assert.equal(choose('Up'), 'h1');
});

test('two Undo steps never bring back an end from a later choice of the same blocks', () => {
  const { el, block, choose, move, escape } = open();
  el.focusBlock('h1');
  assert.equal(choose('Down'), 'h1,p1');
  assert.equal(move('Down'), 'img,h1,p1,a1');
  block('p1').focus();
  assert.equal(escape(), 'p1');
  assert.equal(choose('Up'), 'h1,p1', 'the same blocks, from the other end');
  assert.equal(move('Down'), 'img,a1,h1,p1');
  assert.ok(el.undo());
  assert.ok(el.undo());
  assert.deepEqual(el.section, startPage());
  assert.equal(el.selected.join(), 'h1,p1');
  assert.equal(choose('Down'), 'h1,p1,img');
});

test('a page loaded with the same block names knows nothing of the choice made before it', () => {
  const { el, choose, move } = open();
  el.focusBlock('p1');
  assert.equal(choose('Up'), 'h1,p1');
  move('Down');
  const steps = el[STANDALONE_HISTORY]().snapshot(Infinity);
  el.section = el.section;
  assert.deepEqual(el.selected, []);
  // The page's stored steps come back with it, as after a reload.
  el[STANDALONE_HISTORY]().restoreSnapshot(steps);
  assert.ok(el.undo());
  assert.equal(el.selected.join(), 'h1,p1');
  assert.equal(choose('Down'), 'h1,p1,img');
});

for (const [name, change] of /** @type {const} */ ([
  ['another document', el => el.setAttribute('doc-id', 'other')],
  ['taken out of the page and put back', el => { el.disconnectedCallback(); el.connectedCallback(); }],
])) {
  test(name + ' ends the choice, also when the same blocks are still chosen', () => {
    const { el, choose } = open();
    el.focusBlock('p1');
    assert.equal(choose('Up'), 'h1,p1');
    change(el);
    assert.equal(el.selected.join(), 'h1,p1');
    assert.equal(choose('Down'), 'h1,p1,img');
  });
}

test('the choice stands while the same blocks are moved, and a click ends it', () => {
  const { el, choose, move } = open();
  el.focusBlock('p1');
  choose('Down');
  move('Up');
  assert.equal(choose('Up'), 'p1', 'the last one taken is taken back');
  choose('Down');
  el.focusBlock('a1');
  el.select(['p1', 'img']);
  assert.equal(choose('Up'), 'p1,img', 'nothing is above, and nothing is dropped');
});
