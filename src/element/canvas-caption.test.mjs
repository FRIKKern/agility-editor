import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page, dispatchFrom, field, key, mount, node } from './text-edit-harness.mjs';

const caption = el => node(el, 'img').firstElementChild.childNodes.find(part => part.localName === 'figcaption');
function click(target) {
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    dispatchFrom(target, type, { isPrimary: true, button: 0, pointerId: 7, detail: 1 });
  }
}

test('the caption takes the caret on the page, keeps the image and saves with Escape in one undo step', () => {
  const { el, doc } = mount();
  const before = el.section, image = node(el, 'img').firstElementChild.firstElementChild;
  click(caption(el));
  const area = caption(el).firstElementChild;
  assert.equal(area?.localName, 'textarea');
  assert.equal(doc.activeElement, area);
  assert.equal(area.getAttribute('aria-label'), 'Caption text');
  assert.match(area.getAttribute('aria-description'), /Esc saves/);
  assert.equal(area.value, before.blocks[2].caption);
  assert.equal(node(el, 'img').firstElementChild.firstElementChild, image);
  assert.equal(el.selected[0], 'img');
  area.value = 'A triangle in winter';
  key(area, 'Escape');
  assert.equal(doc.activeElement, node(el, 'img'));
  assert.equal(caption(el).textContent, 'A triangle in winter');
  assert.deepEqual(el.section.blocks[2], { ...before.blocks[2], caption: 'A triangle in winter' });
  assert.ok(el.undo());
  assert.deepEqual(el.section, before);
  assert.equal(el.undo(), false);
});

test('the image still selects, Enter writes the caption, F2 still reaches image settings', () => {
  const { el, doc } = mount();
  click(node(el, 'img').firstElementChild.firstElementChild);
  assert.equal(doc.activeElement, node(el, 'img'));
  assert.equal(caption(el).firstElementChild, null);
  key(doc.activeElement, 'Enter');
  const area = caption(el).firstElementChild;
  assert.equal(doc.activeElement, area);
  area.value = '';
  key(area, 'Escape');
  assert.equal(field(el, 'img', 'caption'), '');
  let settings;
  node(el, 'img').addEventListener('bp-agility:edit-block', event => { settings = event.detail.id; });
  key(doc.activeElement, 'F2');
  assert.equal(settings, 'img');
});

test('a legacy figure caption edits its visible fallback without rewriting the original text', () => {
  const page = createM1Page();
  const figure = page.blocks[2];
  delete figure.caption;
  figure.text = 'Old label';
  const { el, doc } = mount({}, page);
  click(caption(el));
  const area = caption(el).firstElementChild;
  assert.equal(doc.activeElement, area);
  assert.equal(area.value, 'Old label');
  area.value = 'New caption';
  key(area, 'Escape');
  assert.equal(field(el, 'img', 'caption'), 'New caption');
  assert.equal(field(el, 'img', 'text'), 'Old label');
});

test('read-only captions do not open a writer', () => {
  const { el } = mount({ readonly: '' });
  click(caption(el));
  assert.equal(caption(el).firstElementChild, null);
});
