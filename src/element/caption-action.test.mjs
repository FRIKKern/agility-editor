import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('<main tabindex="0"></main>');
const { document, HTMLElement, customElements, Event, CustomEvent, KeyboardEvent, MouseEvent } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, CSS: { escape: id => id } });
await import('./bp-agility.js');

const outside = document.querySelector('main');
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const key = (key, props = {}, at = document.activeElement) =>
  !at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...props }));
const double = target => !target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

function mount(t, id, page = createM1Page()) {
  const el = document.createElement('bp-agility');
  const batches = [], requests = [];
  el.addEventListener('bp-agility:ops', e => batches.push(e.detail.ops));
  el.addEventListener('bp-agility:edit-block', e => { e.preventDefault(); requests.push(e.detail.id); });
  document.body.append(el);
  t.after(() => el.remove());
  el.section = page;
  assert.ok(el.focusBlock(id));
  const block = () => el.querySelector('[data-block-id="' + id + '"]');
  const box = () => block().querySelector('[data-slot="agility-text"]');
  return { el, block, box, batches, requests };
}

function type(area, value) {
  area.value = value;
  area.dispatchEvent(new Event('input', { bubbles: true }));
}

for (const [id, field, name, selector] of [
  ['img', 'caption', 'Image caption', 'figcaption'],
  ['a1', 'label', 'Action label', 'a'],
]) {
  for (const method of ['Enter', 'double-click']) {
    test(name + ' opens by ' + method + ' and saves only its words in one step', async t => {
      const { el, block, box, batches, requests } = mount(t, id);
      const before = el.section, original = before.blocks.find(b => b.id === id);
      const image = block().querySelector('img'), host = block().querySelector(selector);
      assert.ok(method === 'Enter' ? key('Enter') : double(image ?? host));
      const area = box();
      assert.equal(document.activeElement, area);
      assert.equal(area.value, original[field]);
      assert.equal(area.getAttribute('aria-label'), name);
      assert.match(area.getAttribute('aria-description'), /^Enter or Esc saves your words\.$/);
      assert.equal(area.style.position, 'absolute');
      assert.deepEqual(requests, []);
      type(area, 'Changed');
      type(area, 'New words');
      assert.equal(box(), area);
      assert.equal(block().querySelector(selector), host);
      if (image) {
        assert.equal(block().querySelector('img'), image);
        assert.equal(image.getAttribute('alt'), original.alt);
        assert.equal(image.getAttribute('src'), original.src);
      } else {
        assert.equal(host.getAttribute('href'), original.href);
        assert.equal(host.contains(area), false);
      }
      assert.deepEqual(el.section, before);
      assert.deepEqual(batches, []);
      assert.equal(key('Enter', { isComposing: true }), false);
      assert.ok(key('Enter', { repeat: true }));
      assert.equal(box(), area);
      assert.ok(key('Enter'));
      await flush();
      const after = structuredClone(before);
      after.blocks.find(b => b.id === id)[field] = 'New words';
      assert.deepEqual(el.section, after);
      assert.equal(box(), null);
      assert.equal(block().querySelector(selector).textContent, 'New words');
      assert.equal(document.activeElement, block());
      assert.deepEqual(batches.map(ops => ops.map(({ op, id, set }) => ({ op, id, set }))),
        [[{ op: 'patch-block', id, set: { [field]: 'New words' } }]]);
      assert.ok(el.undo());
      assert.deepEqual(el.section, before);
      assert.equal(el.undo(), false);
      assert.ok(el.redo());
      assert.deepEqual(el.section, after);
    });
  }

  test(name + ' keeps its words on Escape, in one step, and the following blur adds none', async t => {
    const { el, block, box, batches, requests } = mount(t, id), before = el.section;
    assert.ok(key('Enter'));
    const area = box();
    assert.match(area.getAttribute('aria-description'), /^Enter or Esc saves your words\.$/);
    type(area, 'Kept words');
    assert.equal(key('Escape', { isComposing: true }), false);
    assert.ok(key('Escape'));
    area.dispatchEvent(new Event('blur'));
    await flush();
    assert.equal(document.activeElement, block());
    assert.equal(box(), null);
    assert.equal(block().querySelector(selector).textContent, 'Kept words');
    assert.equal(el.section.blocks.find(b => b.id === id)[field], 'Kept words');
    assert.equal(batches.length, 1);
    const { rev } = el;
    assert.ok(key('Enter'));
    assert.ok(key('Escape'));
    assert.equal(el.rev, rev, 'a text that was only opened is as it was');
    assert.ok(el.undo());
    assert.deepEqual(el.section, before);
    assert.equal(el.undo(), false);
    assert.ok(key('F2'));
    assert.deepEqual(requests, [id]);
  });

  test(name + ' keeps a refused draft editable, and Escape throws none of it away', async t => {
    const { el, box, batches } = mount(t, id), before = el.section;
    el.accept = async () => { throw new Error('Rejected'); };
    assert.ok(key('Enter'));
    type(box(), 'Not accepted');
    for (const sends of ['Enter', 'Escape']) {
      assert.ok(key(sends));
      await flush();
      assert.equal(document.activeElement, box());
      assert.equal(box().readOnly, false);
      assert.equal(box().value, 'Not accepted');
      assert.match(el.querySelector('[role=alert]').textContent, /Enter to retry/);
    }
    assert.deepEqual(el.section, before);
    assert.deepEqual(batches, []);
    el.accept = null;
    assert.ok(key('Escape'));
    await flush();
    assert.equal(el.section.blocks.find(b => b.id === id)[field], 'Not accepted');
  });

  test(name + ' respects outside focus on blur and after a delayed save', async t => {
    const { el, block, box, batches } = mount(t, id);
    assert.ok(key('Enter'));
    type(box(), 'Blurred');
    outside.focus();
    await flush();
    assert.equal(document.activeElement, outside);
    assert.equal(box(), null);
    assert.equal(el.section.blocks.find(b => b.id === id)[field], 'Blurred');
    assert.equal(key('Enter', {}, block()), false);
    assert.equal(double(block()), false);
    assert.equal(document.activeElement, outside);
    el.focusBlock(id);
    /** @type {(value: unknown) => void} */ let accept = () => assert.fail('no pending save');
    el.accept = () => new Promise(resolve => { accept = resolve; });
    assert.ok(key('Enter'));
    type(box(), 'Accepted');
    assert.ok(key('Enter'));
    assert.ok(!box().readOnly, 'it takes letters while the app thinks');
    outside.focus();
    accept({ rev: 'next' });
    await flush();
    assert.equal(document.activeElement, outside);
    assert.equal(el.section.blocks.find(b => b.id === id)[field], 'Accepted');
    assert.equal(batches.length, 2);
  });
}

test('an image without a caption keeps its picture on Escape, commit, clear and undo', t => {
  const page = createM1Page();
  page.blocks[2] = { id: 'img', type: 'image', src: '/picture.png', alt: 'A cliff' };
  const { el, block, box } = mount(t, 'img', page);
  const image = block().querySelector('img');
  assert.ok(double(image));
  assert.equal(box().value, '');
  assert.ok(key('Escape'));
  assert.equal(block().querySelector('img'), image);
  assert.equal(block().querySelector('figcaption'), null);
  key('Enter');
  type(box(), 'A view');
  key('Enter');
  assert.deepEqual(el.section.blocks[2], { ...page.blocks[2], caption: 'A view' });
  key('Enter');
  type(box(), '');
  key('Enter');
  assert.deepEqual(el.section.blocks[2], { ...page.blocks[2], caption: '' });
  assert.ok(el.undo());
  assert.equal(el.section.blocks[2].caption, 'A view');
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('a legacy action edits its words wherever a reader finds them, keeps its link, and rejects blank words', t => {
  const page = createM1Page();
  page.blocks[3].text = '  Old words  ';
  const { el, box, batches } = mount(t, 'a1', page);
  key('Enter');
  assert.equal(box().value, '  Old words  ');
  type(box(), '  ');
  key('Enter');
  assert.equal(box().getAttribute('aria-invalid'), 'true');
  assert.deepEqual(batches, []);
  type(box(), 'New\nwords');
  key('Enter');
  assert.deepEqual(el.section.blocks[3], { ...page.blocks[3], text: 'New words', label: 'New words' });
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});
