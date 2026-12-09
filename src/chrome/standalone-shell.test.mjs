import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { bootStandalone } from './standalone-shell.js';

class TestElement extends EventTarget {
  attributes = new Map();
  hidden = false;
  textContent = '';

  toggleAttribute(name, enabled) {
    this.attributes.set(name, enabled);
  }

  querySelectorAll() { return []; }
}

function fixture(t) {
  const ids = [...readFileSync(new URL('../../index.html', import.meta.url), 'utf8').matchAll(/\sid="([^"]+)"/g)];
  const elements = new Map(ids.map(([, id]) => [id, new TestElement()]));
  const details = new TestElement();
  const nav = new TestElement();
  const doc = {
    defaultView: { matchMedia: () => ({ matches: true }) },
    getElementById: (id) => elements.get(id),
    querySelector: (selector) => ({ '.details': details, '.top nav': nav })[selector],
  };
  const editor = /** @type {import('./standalone-shell.js').ShellEditor} */ (/** @type {unknown} */ (
    Object.assign(new TestElement(), { ownerDocument: doc, readOnly: true, selected: [] })
  ));
  const initial = { section: createM1Page(), rev: '1' };
  const fetch = t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/draft' && !options) return Response.json(initial);
    if (path === '/api/draft' && options.method === 'PUT') {
      const { section } = JSON.parse(options.body);
      return Response.json({ section, rev: '2' });
    }
    if (path === '/api/reset' && options.method === 'POST') return Response.json({ ...initial, rev: '3' });
    throw new Error(`Unexpected request: ${path}`);
  });
  const log = t.mock.method(console, 'error', () => {});
  return { doc, editor, details, nav, elements, initial, fetch, log };
}

test('mounts panels in list order and gives them the standalone context', async (t) => {
  const { doc, editor, details, nav, initial, fetch, log } = fixture(t);
  const called = [];
  const mounts = ['third', 'first', 'second'].map((id) => ({
    id,
    mount(ctx) { called.push({ id, ctx, draft: ctx.getDraft(), requests: fetch.mock.callCount() }); },
  }));
  await bootStandalone(editor, mounts);

  assert.deepEqual(called.map(({ id }) => id), ['third', 'first', 'second']);
  for (const { ctx, draft, requests } of called) {
    assert.equal(ctx.doc, doc);
    assert.equal(ctx.editor, editor);
    assert.equal(ctx.details, details);
    assert.equal(ctx.nav, nav);
    assert.equal(draft, undefined);
    assert.equal(requests, 0);
    assert.deepEqual(ctx.getDraft(), initial);
  }
  assert.equal(log.mock.callCount(), 0);
});

test('a throwing mount leaves later panels and editor saves working', async (t) => {
  const { editor, elements, initial, fetch, log } = fixture(t);
  const saved = [];
  const error = new Error('Broken panel');

  await bootStandalone(editor, [
    { id: 'broken', mount() { throw error; } },
    { id: 'next', mount() { return (draft) => { saved.push(draft); }; } },
  ]);

  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Saved heading';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [['Panel "broken" failed to mount.', error]]);
  const [path, options] = fetch.mock.calls[1].arguments;
  assert.equal(path, '/api/draft');
  assert.equal(options.method, 'PUT');
  assert.deepEqual(JSON.parse(options.body), { section, rev: '1' });
  assert.equal(editor.rev, '2');
  assert.equal(editor.readOnly, false);
  assert.equal(elements.get('draft-error').textContent, '');
  assert.deepEqual(saved, [initial, { section, rev: '2' }]);
});

test('fans out onSaved after applying drafts even when a listener throws', async (t) => {
  const { editor, elements, initial, log } = fixture(t);
  const seen = [];
  const watch = (id) => ({
    id,
    mount(ctx) {
      return (draft) => {
        seen.push([id, draft.rev, ctx.getDraft() === draft, editor.rev, editor.readOnly]);
      };
    },
  });
  const error = new Error('Broken listener');
  await bootStandalone(editor, [
    watch('first'),
    { id: 'broken', mount() { return () => { throw error; }; } },
    watch('last'),
  ]);
  elements.get('reset').dispatchEvent(new Event('click'));
  await setImmediate();

  assert.deepEqual(seen, [
    ['first', '1', true, '1', false], ['last', '1', true, '1', false],
    ['first', '3', true, '3', false], ['last', '3', true, '3', false],
  ]);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [
    ['Panel "broken" failed to update.', error],
    ['Panel "broken" failed to update.', error],
  ]);
  assert.deepEqual(editor.section, initial.section);
  assert.equal(elements.get('draft-error').textContent, '');
});

test('a failed save whose reload also fails hands panels the draft the editor went back to', async (t) => {
  const { editor, elements, initial, fetch, log } = fixture(t);
  const seen = [];
  await bootStandalone(editor, [
    // Wrong on purpose: plain JS hosts can return these despite the JSDoc type.
    /** @type {any} */ ({ id: 'handle', mount() { return { destroy() {} }; } }),
    /** @type {any} */ ({ id: 'async', async mount() { return () => {}; } }),
    { id: 'panel', mount() { return (draft) => { seen.push(draft); }; } },
  ]);
  fetch.mock.mockImplementation(async () => { throw new Error('Server is down'); });
  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Rejected heading';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.deepEqual(editor.section, initial.section);
  assert.equal(elements.get('draft-error').textContent, 'Server is down');
  assert.deepEqual(seen, [initial, initial]);
  assert.equal(log.mock.callCount(), 0, 'a mount returning a handle or a promise is not called as onSaved');
});
