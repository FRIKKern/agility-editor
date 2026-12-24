import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountAgilityEditor } from '@agility/editor';
import { initialPage, service } from '../test-support/field-flow-service.mjs';

const { window } = new JSDOM('<main><p>Host</p></main>', { url: 'https://example.org' });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
const host = document.querySelector('main');
const get = selector => host.querySelector(selector);
const click = label => {
  const button = get(`ui-button[aria-label="${label}"] [data-slot=button]`);
  assert.ok(button && !button.closest('[hidden],[disabled]'), label);
  button.click();
};
function type(selector, text) {
  const input = get(selector);
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input;
}
const snapshot = ({ section, fields, values }) => structuredClone({ section, fields, values });
const link = 'https://example.org/harbor';
const words = 'Along the harbor';

function author(editor) {
  editor.select(['h1']);
  click('Edit paragraph');
  type('textarea[aria-label="Paragraph text"]', words).setSelectionRange(10, words.length);
  type('input[aria-label="Link URL"]', link);
  click('Apply link');
  click('Apply paragraph');
  assert.equal(editor.section.blocks[0].type, 'paragraph');
  assert.equal(get('p a').href, link);
}

function create(editor) {
  type('input[aria-label="Field name"]', 'ingress');
  type('input[aria-label="Field title"]', 'Ingress');
  click('Add field and fill this block');
  assert.deepEqual(editor.fields, [{ name: 'ingress', title: 'Ingress', type: 'portableDoc' }]);
  assert.equal(editor.section.blocks[0].binding.field, 'ingress');
  assert.equal(editor.values.ingress.blocks[0].content.at(-1).marks[0].href, link);
}

test('Paper edits, binds, moves and reuses a linked paragraph in one history, then saves and reopens', async t => {
  const page = initialPage();
  const other = structuredClone(page.sections[0]);
  other.id = 'more';
  other.blocks = [];
  for (const frame of Object.values(other.layout.frames)) frame.places = {};
  page.sections.push(other);
  const server = service(page);
  const calls = [];
  const barkpark = { ...server.options, request(url, init) {
    calls.push([init.method, new URL(url).pathname]);
    return server.options.request(url, init);
  } };
  const app = await mountAgilityEditor(host, { barkpark });
  t.after(app.destroy);
  const { editor } = app;
  const states = [snapshot(editor)];
  const record = () => states.push(snapshot(editor));
  author(editor);
  record();
  create(editor);
  record();
  click('Lead paragraph');
  assert.equal(editor.section.blocks[0].tone, 'lead');
  record();
  assert.ok(app.setViewport('compact'));
  assert.equal(editor.frame, 'compact');
  click('Layout');
  type('input[name=colSpan]', '6');
  type('input[name=col]', '2');
  click('Apply layout');
  const layout = editor.section.layout;
  assert.deepEqual(layout.frames.compact.places.h1.area, [1, 2, 3, 8]);
  assert.deepEqual(layout.frames.wide, page.sections[0].layout.frames.wide);
  record();
  assert.ok(app.setViewport('wide'));
  editor.select(['p1']);
  const picker = get('ui-select[aria-label="Document field"]');
  picker.value = 'ingress';
  picker.dispatchEvent(new Event('valuechange'));
  await Promise.resolve();
  click('Fill this block');
  click('Keep existing value');
  record();
  const rendered = () => [...editor.querySelectorAll('[data-block-id] p')].map(p => p.textContent);
  assert.deepEqual(rendered(), [words, words]);
  click('Edit paragraph');
  const revised = 'Walk ' + words;
  type('textarea[aria-label="Edit Ingress"]', revised);
  assert.deepEqual(rendered(), [revised, revised]);
  click('Apply paragraph');
  assert.deepEqual(rendered(), [revised, revised]);
  assert.deepEqual(editor.section.layout, layout);
  assert.deepEqual(editor.section.blocks.map(b => b.tone), ['lead', undefined]);
  record();
  for (const state of states.slice(0, -1).reverse()) {
    app.undo();
    assert.deepEqual(snapshot(editor), state);
  }
  assert.equal(app.dirty, false);
  for (const state of states.slice(1)) {
    app.redo();
    assert.deepEqual(snapshot(editor), state);
  }
  assert.equal(app.dirty, true);
  await app.save();
  assert.equal(app.dirty, false);
  const expected = states.at(-1);
  const { section, fields, values } = expected;
  assert.deepEqual(server.posts[0].set, { sections: [section, other], fields, values });
  app.undo();
  assert.notDeepEqual(snapshot(editor), expected);
  await app.reopen({ discard: true });
  assert.deepEqual(snapshot(editor), expected);
  assert.deepEqual(rendered(), [revised, revised]);
  assert.equal(editor.querySelectorAll(`p a[href="${link}"]`).length, 2);
  const prefix = '/w/w/p/p/v2025-02-19/data/';
  assert.deepEqual(calls, [['GET', prefix + 'query/test'], ['POST', prefix + 'mutate/test'],
    ['GET', prefix + 'query/test']]);
  app.destroy();
  assert.equal(host.textContent, 'Host');
});

for (const [status, message] of [[412, /changed elsewhere/], [401, /authorized/], [403, /authorized/],
  [422, /rejected/], ['abort', /canceled/]]) {
  test(`Paper preserves the atomic local binding after ${status}`, async t => {
    const server = service();
    const app = await mountAgilityEditor(host, { barkpark: server.options });
    t.after(app.destroy);
    const { editor } = app;
    author(editor);
    create(editor);
    const local = snapshot(editor);
    const original = structuredClone(server.page);
    server.fail(status);
    await assert.rejects(app.save(), status === 412 ? { rev: 'current-rev', message } : message);
    assert.deepEqual(server.page, original);
    assert.equal(server.posts.length, 1);
    assert.deepEqual(snapshot(editor), local);
    await assert.rejects(app.reopen(), /Save your changes/);
    app.undo();
    assert.deepEqual(editor.fields, []);
    assert.deepEqual(editor.values, {});
    assert.equal(editor.section.blocks[0].binding, undefined);
    app.redo();
    assert.deepEqual(snapshot(editor), local);
    server.fail(0);
    await app.save();
    assert.deepEqual(server.page.fields, local.fields);
    assert.deepEqual(server.page.values, local.values);
    assert.equal(server.posts[1].ifRevisionID, original.rev);
  });
}

test('a pending save acknowledges only its snapshot and a pending reopen cannot erase an edit', async t => {
  const server = service();
  let release;
  let wait = Promise.resolve();
  const barkpark = { ...server.options, async request(url, init) {
    await wait;
    return server.options.request(url, init);
  } };
  const app = await mountAgilityEditor(host, { barkpark });
  t.after(app.destroy);
  author(app.editor);
  wait = new Promise(done => { release = done; });
  const saving = app.save();
  const again = [app.save(), app.save()];
  await assert.rejects(app.reopen(), /in progress/);
  create(app.editor);
  release();
  await saving;
  assert.deepEqual(server.posts[0].set.fields, []);
  await Promise.all(again);
  assert.equal(server.page.fields.length, 1);
  assert.equal(server.posts.length, 2);
  assert.equal(app.unsaved, false);
  wait = new Promise(done => { release = done; });
  const opening = app.reopen();
  click('Lead paragraph');
  release();
  await assert.rejects(opening, /Save your changes/);
  assert.equal(app.editor.section.blocks[0].tone, 'lead');
  assert.ok(app.dirty);
});

test('the caller can abort a pending mutation without detaching the field or resetting history', async t => {
  const server = service();
  const barkpark = { ...server.options, request(url, init) {
    if (init.method === 'GET') return server.options.request(url, init);
    return new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    });
  } };
  const app = await mountAgilityEditor(host, { barkpark });
  t.after(app.destroy);
  author(app.editor);
  create(app.editor);
  const local = snapshot(app.editor);
  const controller = new AbortController();
  const saving = app.save(controller.signal);
  await Promise.resolve();
  controller.abort();
  await assert.rejects(saving, /canceled/);
  assert.deepEqual(snapshot(app.editor), local);
  assert.deepEqual(server.page.fields, []);
  app.undo();
  assert.deepEqual(app.editor.fields, []);
});

test('mounted workspaces isolate panel ids, keyboard history and pending paragraph edits', async t => {
  const section = initialPage().sections[0];
  const places = [document.createElement('div'), document.createElement('div')];
  host.append(...places);
  t.after(() => places.forEach(place => place.remove()));
  const first = await mountAgilityEditor(places[0], { section });
  const second = await mountAgilityEditor(places[1], { section });
  t.after(first.destroy);
  t.after(second.destroy);
  const names = [...host.querySelectorAll('section[aria-labelledby]')].map(el => el.getAttribute('aria-labelledby'));
  assert.equal(new Set(names).size, names.length);
  author(first.editor);
  assert.equal(second.dirty, false);
  click('Edit paragraph');
  type('textarea[aria-label="Paragraph text"]', 'Still editing');
  await assert.rejects(first.save(), /Apply or cancel/);
  await assert.rejects(first.reopen({ discard: true }), /Apply or cancel/);
  assert.equal(get('textarea[aria-label="Paragraph text"]').value, 'Still editing');
  const atCancel = first.editor.section;
  click('Cancel paragraph');
  const undo = () => first.editor.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'z', ctrlKey: true,
    bubbles: true, cancelable: true }));
  undo();
  assert.match(JSON.stringify(first.editor.section), /Still editing/, 'one Undo brings the cancelled words');
  undo();
  assert.deepEqual(first.editor.section, section);
  first.redo();
  assert.match(JSON.stringify(first.editor.section), /Still editing/, 'Redo goes back the way Undo went');
  first.redo();
  assert.deepEqual(first.editor.section, atCancel);
  await first.save();
  first.undo();
  await first.reopen({ discard: true });
  assert.equal(first.editor.querySelector('p a').href, link);
  first.destroy();
  assert.ok(second.editor.isConnected);
});

test('a shadow host saves its own field list after create and undo', async t => {
  const node = document.createElement('div');
  host.append(node);
  const shadow = node.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  shadow.append(container);
  const app = await mountAgilityEditor(container, { section: initialPage().sections[0] });
  t.after(() => { app.destroy(); node.remove(); });
  app.editor.select(['p1']);
  for (const [label, text] of [['Field name', 'ingress'], ['Field title', 'Ingress']]) {
    const input = container.querySelector(`input[aria-label="${label}"]`);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  container.querySelector('[aria-label="Add field and fill this block"] [data-slot=button]').click();
  const draft = await app.save();
  assert.equal(draft.fields[0]?.title, 'Ingress');
  assert.equal(draft.values.ingress, 'Another paragraph');
  app.undo();
  assert.deepEqual((await app.save()).fields, []);
});

test('destroy releases the listeners on width and colours, and an aborted mount leaves the host intact', async t => {
  const listeners = new Set();
  window.matchMedia = () => ({
    matches: true,
    addEventListener: (_, listener) => listeners.add(listener),
    removeEventListener: (_, listener) => listeners.delete(listener),
  });
  t.after(() => { delete window.matchMedia; });
  const app = await mountAgilityEditor(host);
  assert.equal(listeners.size, 2, 'View listens for a phone\'s width and for forced colours');
  app.destroy();
  assert.equal(listeners.size, 0);
  await assert.rejects(mountAgilityEditor(host, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(host.textContent, 'Host');
});
