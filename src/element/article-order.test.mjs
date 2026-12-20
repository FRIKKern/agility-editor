import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { insertionOps } from '../chrome/palette-insertion.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { buildSurfaceExport } from '../core/surface-export.js';
import { dispatchFrom, mount } from './embed-harness.mjs';
import { applyEditorOp } from './proof.js';

const second = 'paragraph-block-1', quote = 'quote-block-1';
const moved = ['h1', 'p1', quote, second, 'img', 'a1'];
const line = '[data-slot="agility-compact-order"]';
const block = (el, id) => el.querySelector(`[data-block-id="${id}"]`);

function article() {
  let section = startPage();
  for (const [type, after] of [['paragraph', 'p1'], ['quote', second]]) {
    const plan = instantiateTemplate(type, { section, doc: {}, schema: { type: 'page', fields: [] } });
    for (const op of insertionOps(section, plan, after)) section = applyEditorOp(section, op, true).section;
  }
  section.blocks.find(b => b.id === second).text = 'That third Tuesday';
  section.blocks.find(b => b.id === quote).text = 'Remember the river.';
  return section;
}

function move(el, key = 'ArrowUp') {
  el.focusBlock(quote);
  assert.ok(dispatchFrom(block(el, quote), 'keydown', { key, altKey: true }).defaultPrevented);
  dispatchFrom(block(el, quote), 'keyup', { key: 'Alt' });
}

function together(el, order) {
  assert.deepEqual(el.section.blocks.map(b => b.id), order);
  assert.equal(el.querySelector(line), null);
  for (const frame of ['wide', 'compact']) {
    el.frame = frame;
    const nodes = [...el.querySelectorAll('[data-block-id]')];
    assert.deepEqual(nodes.map(n => n.getAttribute('data-block-id')), order);
    const areas = nodes.map(n => n.getAttribute('data-area').split(',').map(Number));
    assert.ok(areas.every(([start], i) => i === 0 || start >= areas[i - 1][2]));
  }
}

function surfaces(section) {
  const { email, tui } = buildSurfaceExport(section, { emailTheme: { ink: [240, 240, 240], paper: [16, 16, 16] } });
  assert.deepEqual([...email.html.matchAll(/data-block-id="([^"]+)"/g)].map(m => m[1]), moved);
  assert.match(tui.frame, /Remember the river\.[\s\S]*That third Tuesday/);
}

for (const frame of ['wide', 'compact']) {
  test(frame + ' moves the new quote before paragraph two on every surface, including after reopen', () => {
    const page = article();
    const { el, doc, details } = mount({ frame }, page);
    assert.equal(page.blocks[3].id, quote);
    move(el);
    assert.equal(doc.activeElement, block(el, quote));
    assert.equal(details('ops').length, 1);
    assert.deepEqual(details('error'), []);
    const saved = JSON.parse(JSON.stringify(el.section));
    surfaces(saved);
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    assert.ok(el.redo());
    assert.deepEqual(el.section, saved);
    together(el, moved);
    const reopened = mount({ frame }, saved);
    together(reopened.el, moved);
    reopened.el.focusBlock(quote);
    dispatchFrom(block(reopened.el, quote), 'keydown', { key: 'ArrowDown' });
    assert.equal(reopened.doc.activeElement, block(reopened.el, second));
  });
}

for (const pin of [true, false]) {
  test('a separate Compact order survives until Follow, including a legacy grid, pin = ' + pin, () => {
    const page = article();
    const compact = page.layout.frames.compact;
    if (pin) compact.pin = { by: 'owner', reason: 'Action before photo' };
    else delete compact.pin;
    compact.places.a1.area = [8, 1, 10, 9];
    compact.places.img = { area: [10, 2, 16, 8], focal: [0.2, 0.7], z: 2 };
    const first = mount({ frame: 'wide' }, page);
    move(first.el);
    assert.deepEqual(first.el.section.layout.frames.compact, compact);
    const saved = JSON.parse(JSON.stringify(first.el.section));
    surfaces(saved);
    const { el, doc, details } = mount({ frame: 'wide' }, saved);
    for (const frame of ['wide', 'compact']) {
      el.frame = frame;
      const note = el.querySelector(line);
      assert.equal(note?.parentElement?.getAttribute('data-slot'), 'agility-bar');
      assert.equal(note?.childNodes[0].textContent, 'Compact shows blocks in a different order.');
    }
    el.focusBlock(quote);
    dispatchFrom(block(el, quote), 'keydown', { key: 'ArrowDown' });
    assert.equal(doc.activeElement, block(el, second), 'keyboard navigation uses document order');
    el.focusBlock(quote);
    const follow = el.querySelector('[aria-label="Follow article order"]');
    const button = /** @type {HTMLElement} */ (follow.childNodes[0]);
    button.focus();
    dispatchFrom(button, 'click');
    assert.deepEqual(details('error'), []);
    assert.equal(details('ops').length, 1);
    assert.equal(doc.activeElement, block(el, quote));
    together(el, moved);
    const image = { ...compact.places.img, area: [8, 2, 14, 8] };
    assert.deepEqual(el.section.layout.frames.compact.places.img, image);
    assert.ok(el.undo());
    assert.deepEqual(el.section, saved);
    assert.ok(el.querySelector(line));
    assert.ok(el.redo());
    const followed = el.section;
    together(el, moved);
    move(el, 'ArrowDown');
    together(el, page.blocks.map(b => b.id));
    assert.deepEqual(el.section.layout.frames.compact.places.img, image);
    assert.ok(el.undo());
    assert.deepEqual(el.section, followed);
    assert.ok(el.undo());
    assert.deepEqual(el.section, saved);
  });
}
