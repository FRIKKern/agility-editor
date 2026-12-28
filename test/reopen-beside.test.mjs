// The second read waits for the author. No timer decides whether the key or the answer came first.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { afterPress } from '../src/canvas/open-form.js';
import { service } from '../test-support/field-flow-service.mjs';
import { document, Event } from '../test-support/publish-panel.mjs';

const message = 'What you typed beside the page changed. Your page is still here, so try again.';
const discard = { discard: true };

async function mount(t) {
  const host = document.body.appendChild(document.createElement('main'));
  const server = service(), asked = Promise.withResolvers(), answer = Promise.withResolvers();
  let reads = 0;
  const request = async (url, init) => {
    assert.equal(init.method, 'GET');
    const result = await server.options.request(url, init);
    if (++reads === 2) {
      asked.resolve();
      await answer.promise;
    }
    return result;
  };
  const app = await mountAgilityEditor(host, { barkpark: { ...server.options, request } });
  t.after(() => { answer.resolve(); app.destroy(); host.remove(); });
  const { editor } = app, before = structuredClone(editor.section);
  assert.equal(reads, 1);
  assert.equal(editor.rev, 'a');
  server.page.rev = 'b';
  server.page.sections[0].blocks[1].text = 'Their version';
  const choose = id => assert.ok(editor.focusBlock(id));
  choose('p1');
  const get = selector => {
    const part = host.querySelector(selector);
    assert.ok(part && !part.closest('[hidden]'), selector);
    return part;
  };
  const layout = () => get('ui-button[aria-label="Layout"] [data-slot=button]').click();
  const box = label => get(`input[aria-label="${label}"]`);
  function type(label, value) {
    const input = box(label);
    assert.ok(!input.disabled && !input.readOnly);
    input.focus();
    assert.equal(document.activeElement, input);
    assert.notEqual(input.value, value);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    assert.equal(input.value, value);
    return input;
  }
  async function start() {
    const opening = app.reopen(discard);
    await Promise.race([asked.promise, opening.then(() => assert.fail('opened before the answer'))]);
    assert.equal(reads, 2);
    return { opening, send: answer.resolve };
  }
  async function kept(opening, focus) {
    assert.equal(document.activeElement, focus);
    assert.equal(app.unsaved, true);
    assert.equal(app.dirty, false);
    await assert.rejects(opening, { message });
    assert.equal(editor.rev, 'a');
    assert.deepEqual(editor.section, before);
    assert.equal(app.unsaved, true);
    assert.equal(document.activeElement, focus);
    assert.ok(focus.isConnected);
  }
  async function opened(opening, count = 2) {
    const { discarded } = await opening;
    assert.equal(reads, count);
    assert.equal(editor.rev, 'b');
    assert.equal(editor.section.blocks[1].text, 'Their version');
    assert.deepEqual(discarded, { section: before, fields: [], values: {} });
    assert.equal(app.unsaved, false);
  }
  return { app, get, box, type, choose, layout, start, kept, opened, retry: () => opened(app.reopen(discard), 3) };
}

for (const [what, label, was, now] of [
  ['new name', 'Field name', '', 'lead'],
  ['new title', 'Field title', '', 'Lead'],
  ['same length', 'Field name', 'lead', 'body'],
  ['valid span', 'Column span', '', '9'],
  ['invalid span', 'Column span', '', '0'],
  ['changed span', 'Column span', '9', '8'],
]) test(`discard waits for a second yes — ${what}`, async t => {
  const { box, type, layout, start, kept, retry } = await mount(t);
  if (label === 'Column span') layout();
  if (was) type(label, was);
  const { opening, send } = await start();
  const input = type(label, now);
  if (label === 'Column span') assert.equal(input.closest('ui-field').hasAttribute('invalid'), now === '0');
  send();
  await kept(opening, input);
  assert.equal(box(label), input);
  assert.equal(input.value, now);
  await retry();
});

test('a title waiting at another block', async t => {
  const { box, choose, get, type, start, kept, retry } = await mount(t);
  type('Field name', 'lead');
  type('Field title', 'Sand');
  choose('h1');
  const { opening, send } = await start();
  choose('p1');
  type('Field title', 'Wind');
  choose('h1');
  assert.equal(box('Field title').value, '');
  assert.match(get('[data-slot=agility-field-kept]').textContent, /lead/);
  send();
  await kept(opening, get('[data-block-id=h1]'));
  choose('p1');
  assert.equal(box('Field title').value, 'Wind');
  await retry();
});

test('a number as the answer comes', async t => {
  const { type, layout, start, kept, retry } = await mount(t);
  layout();
  const { opening, send } = await start();
  send();
  const input = type('Column span', '0');
  await kept(opening, input);
  assert.equal(input.value, '0');
  await retry();
});

test('already there at yes', async t => {
  const { app, type, layout, start, opened, choose, box } = await mount(t);
  type('Field name', 'lead');
  type('Field title', 'Lead');
  layout();
  type('Column span', '0');
  assert.equal(app.unsaved, true);
  const { opening, send } = await start();
  send();
  await opened(opening);
  choose('p1');
  assert.equal(box('Field name').value, '');
  assert.equal(box('Field title').value, '');
  assert.notEqual(box('Column span').value, '0');
});

test('letters taken back', async t => {
  const { app, type, start, opened } = await mount(t);
  const { opening, send } = await start();
  type('Field title', 'Lead');
  assert.equal(app.unsaved, true);
  type('Field title', '');
  assert.equal(app.unsaved, false);
  send();
  await opened(opening);
});

test('same words after changing blocks', async t => {
  const { box, type, choose, start, opened } = await mount(t);
  type('Field title', 'Wind');
  choose('h1');
  type('Field title', 'Sand');
  const { opening, send } = await start();
  choose('p1');
  assert.equal(box('Field title').value, 'Wind');
  send();
  await opened(opening);
});

test('only a type picked', async t => {
  const { app, get, start, opened } = await mount(t);
  const { opening, send } = await start();
  const picker = get('ui-select[aria-label="Field type"]');
  const other = picker.items.find(item => item.value !== picker.value);
  assert.ok(other);
  picker.value = other.value;
  picker.dispatchEvent(new Event('valuechange', { bubbles: true }));
  await null;
  assert.ok(picker.hasAttribute('data-picked'));
  assert.equal(app.unsaved, false);
  send();
  await opened(opening);
});

async function refusedAfterLeaving(app, opening, send) {
  const { editor } = app, before = structuredClone(editor.section), focus = document.activeElement;
  assert.equal(app.dirty, false);
  assert.equal(app.unsaved, false, 'nothing is left in the fields');
  send();
  await assert.rejects(opening, { message });
  assert.equal(editor.rev, 'a');
  assert.deepEqual(editor.section, before);
  assert.equal(document.activeElement, focus);
  assert.ok(focus.isConnected);
}

test('a span waiting for release', async t => {
  const { app, get, box, layout, type, start } = await mount(t), { editor } = app;
  layout();
  const { opening, send } = await start();
  const area = id => editor.section.layout.frames.wide.places[id].area;
  const canvas = get('[data-slot=agility-canvas]'), block = get('[data-block-id=h1]');
  const pointer = (target, name, buttons) => target.dispatchEvent(Object.assign(
    new document.defaultView.MouseEvent(name, { bubbles: true, cancelable: true, buttons }),
    { pointerId: 1, isPrimary: true, pointerType: 'pen' }));
  const released = Promise.withResolvers();
  assert.equal(type('Column span', '9').validity.valid, true);
  pointer(block, 'pointerdown', 1);
  try {
    assert.deepEqual(editor.selected, ['h1']);
    assert.equal(document.activeElement, block);
    assert.equal(box('Column span').value, '10');
    assert.deepEqual(area('p1'), [4, 2, 7, 12]);
    await refusedAfterLeaving(app, opening, send);
    assert.ok(afterPress(canvas, released.resolve, 'words'), 'the press still holds the step');
  } finally { pointer(canvas, 'pointerup', 0); }
  await released.promise;
  assert.deepEqual([area('p1'), area('h1'), app.dirty], [[4, 2, 7, 11], [1, 2, 4, 12], true]);
  assert.deepEqual(editor.selected, ['h1']);
});

for (const where of ['block', 'frame']) {
  for (const why of ['invalid', 'locked', 'at yes']) test(`${why} span left at another ${where}`, async t => {
    const { app, get, layout, type, choose, start, opened, retry } = await mount(t);
    const { editor } = app, old = why === 'at yes', locked = why === 'locked', value = locked ? '9' : '0';
    layout();
    assert.equal(editor.frame, 'wide');
    if (old) type('Column span', value);
    const { opening, send } = await start();
    const input = old ? get('input[name=colSpan]') : type('Column span', value);
    assert.equal(input.closest('ui-field').hasAttribute('invalid'), !locked);
    assert.equal(app.unsaved, true);
    if (locked) {
      editor.readOnly = true;
      await null;
      assert.ok(input.readOnly);
    }
    if (where === 'block') choose('h1');
    else assert.ok(app.setViewport('compact'));
    await null;
    assert.deepEqual(editor.selected, [where === 'block' ? 'h1' : 'p1']);
    assert.equal(editor.frame, where === 'block' ? 'wide' : 'compact');
    assert.equal(input.value, where === 'block' ? '10' : '8');
    const notice = () => get('[data-slot=agility-said-line] > div:not([hidden]) > p[data-words]').textContent;
    const said = notice();
    assert.ok(said.includes(`Not applied on “Another paragraph”: Column span ${value}.`), said);
    assert.match(said, locked ? /editor refused/ : /whole column span/);
    if (old) { send(); return opened(opening); }
    await refusedAfterLeaving(app, opening, send);
    assert.equal(notice(), said);
    await retry();
  });
}

for (const [label, words] of [['Field name', 'lead'], ['Field title', 'Wind'], ['', '']]) {
  test(label ? `type picked after ${label}` : 'type alone at another block', async t => {
    const { app, box, type, get, choose, start, opened, kept, retry } = await mount(t);
    if (label) type(label, words);
    const { opening, send } = await start();
    const picker = get('ui-select[aria-label="Field type"]');
    const other = picker.items.find(item => item.value !== picker.value);
    assert.ok(other && !picker.hasAttribute('disabled'));
    picker.value = other.value;
    picker.dispatchEvent(new Event('valuechange', { bubbles: true }));
    await null;
    assert.ok(picker.hasAttribute('data-picked'));
    if (label !== 'Field name') choose('h1');
    assert.equal(app.unsaved, Boolean(label));
    send();
    if (!label) return opened(opening);
    await kept(opening, label === 'Field name' ? box(label) : get('[data-block-id=h1]'));
    if (label === 'Field title') choose('p1');
    assert.equal(box(label).value, words);
    assert.equal(picker.value, other.value);
    await retry();
  });
}

test('a span taken back', async t => {
  const { app, layout, box, type, start, opened } = await mount(t);
  layout();
  const was = box('Column span').value, { opening, send } = await start();
  type('Column span', '9');
  assert.equal(app.unsaved, true);
  type('Column span', was);
  assert.equal(app.unsaved, false);
  send();
  await opened(opening);
});

test('a second yes takes a new span', async t => {
  const { layout, type, start, kept, retry } = await mount(t);
  layout();
  const { opening, send } = await start();
  const input = type('Column span', '0');
  send();
  await kept(opening, input);
  type('Column span', '9');
  await retry();
});
