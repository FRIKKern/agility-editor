import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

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

test('a conflicting save loads the newer revision without restoring the old checkpoint', async (t) => {
  const { editor, initial, fetch, restoreSpy } = fixture(t);
  await bootStandalone(editor);
  restoreSpy.mock.mockImplementation(() => true);
  const reloaded = structuredClone(initial);
  reloaded.rev = '5';
  reloaded.section.blocks[0].heading = 'Another writer’s heading';
  fetch.mock.mockImplementation(async (path, options) => {
    assert.equal(path, '/api/draft');
    if (options?.method === 'PUT') return Response.json({ error: 'Rev conflict' }, { status: 409 });
    return Response.json(reloaded);
  });

  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Conflicting heading';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.equal(restoreSpy.mock.callCount(), 0);
  assert.deepEqual(editor.section, reloaded.section);
  assert.equal(editor.rev, '5');
});

test('a failed save and reload keep the section restored by the checkpoint', async (t) => {
  const { editor, initial, fetch, restoreSpy } = fixture(t);
  await bootStandalone(editor);
  const restoredSection = structuredClone(initial.section);
  restoreSpy.mock.mockImplementation(() => {
    editor.section = restoredSection;
    return true;
  });
  fetch.mock.mockImplementation(async () => { throw new Error('Server is down'); });

  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Rejected heading';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.equal(restoreSpy.mock.callCount(), 1);
  assert.equal(editor.section, restoredSection);
});

/** Boots with a panel that records isBusy() and every onBusy change. */
async function bootWatchingBusy(editor, extra = []) {
  const changes = [];
  /** @type {import('./standalone-shell.js').PanelContext<any> | undefined} */
  let ctx;
  await bootStandalone(editor, [...extra, {
    id: 'watch',
    mount(context) {
      ctx = context;
      changes.push(['mount', ctx.isBusy()]);
      ctx.onBusy((busy) => { changes.push([busy, ctx.isBusy(), editor.readOnly]); });
    },
  }]);
  assert.ok(ctx, 'the watching panel mounted');
  return { changes, ctx };
}

test('busy holds until the first draft loads', async (t) => {
  const { editor } = fixture(t);
  const { changes, ctx } = await bootWatchingBusy(editor);
  assert.deepEqual(changes, [['mount', true], [false, false, false]]);
  assert.equal(ctx.isBusy(), false);
});

test('busy stays true when the first draft fails to load', async (t) => {
  const { editor, fetch, elements } = fixture(t);
  fetch.mock.mockImplementation(async () => { throw new Error('Server is down'); });
  const { changes, ctx } = await bootWatchingBusy(editor);
  assert.deepEqual(changes, [['mount', true]]);
  assert.equal(ctx.isBusy(), true);
  assert.equal(elements.get('draft-error').textContent, 'Server is down');
});

test('busy is true while a save is pending and false once it succeeds or fails', async (t) => {
  const { editor, initial, fetch } = fixture(t);
  const { changes, ctx } = await bootWatchingBusy(editor);
  changes.length = 0;
  /** @type {(value: Response) => void} */
  let answer = () => {};
  fetch.mock.mockImplementation(async (path, options) => {
    if (options?.method === 'PUT') return new Promise((resolve) => { answer = resolve; });
    if (path === '/api/draft') return Response.json(initial);
    throw new Error(`Unexpected request: ${path}`);
  });
  const section = structuredClone(initial.section);
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(ctx.isBusy(), true, 'busy while the save is pending');
  assert.deepEqual(changes, [[true, true, true]]);
  answer(Response.json({ section, rev: '2' }));
  await setImmediate();
  assert.equal(ctx.isBusy(), false);
  assert.deepEqual(changes, [[true, true, true], [false, false, false]]);

  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  answer(Response.json({ error: 'Rev conflict' }, { status: 409 }));
  await setImmediate();
  await setImmediate();
  assert.equal(ctx.isBusy(), false, 'not busy after a failed save reloads the draft');
  assert.equal(editor.rev, '1');
  assert.equal(changes.length, 4);
  assert.deepEqual(changes.slice(2), [[true, true, true], [false, false, false]]);
});

test('busy clears after a failed save whose reload also fails, and around a reset', async (t) => {
  const { editor, elements, fetch } = fixture(t);
  const { changes, ctx } = await bootWatchingBusy(editor);
  changes.length = 0;
  elements.get('reset').dispatchEvent(new Event('click'));
  assert.equal(ctx.isBusy(), true, 'busy as soon as the reset starts');
  await setImmediate();
  assert.equal(editor.rev, '3');
  assert.deepEqual(changes, [[true, true, true], [false, false, false]]);

  changes.length = 0;
  fetch.mock.mockImplementation(async () => { throw new Error('Server is down'); });
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(elements.get('draft-error').textContent, 'Server is down');
  assert.equal(ctx.isBusy(), false);
  assert.deepEqual(changes, [[true, true, true], [false, false, false]]);
});

test('a throwing onBusy is logged under its panel id; others and unsubscribe still work', async (t) => {
  const { editor, elements, log } = fixture(t);
  const error = new Error('Broken busy');
  const quiet = [];
  let stop = () => {};
  const { changes } = await bootWatchingBusy(editor, [
    { id: 'broken', mount(ctx) { ctx.onBusy(() => { throw error; }); } },
    { id: 'quiet', mount(ctx) { stop = ctx.onBusy((busy) => { quiet.push(busy); }); } },
  ]);
  stop();
  stop();
  elements.get('reset').dispatchEvent(new Event('click'));
  await setImmediate();

  assert.deepEqual(quiet, [false], 'the unsubscribed panel heard only the initial load');
  assert.deepEqual(changes.map(([busy]) => busy), ['mount', false, true, false]);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args),
    Array(3).fill(['Panel "broken" failed to follow busy.', error]));
});

test('the draft\'s document fields go with each save, and setFields replaces them for the next one', async (t) => {
  const { editor, initial, fetch } = fixture(t);
  /** @type {import('./standalone-shell.js').DocField[]} */
  const [headline, lead] = [{ name: 'headline', title: 'Headline', type: 'string' },
    { name: 'lead', title: 'Lead', type: 'text' }];
  initial.fields = [headline];
  /** @type {import('./standalone-shell.js').PanelContext<typeof editor>[]} */
  const contexts = [];
  await bootStandalone(editor, [{ id: 'fields', mount(ctx) { contexts.push(ctx); } }]);
  const sent = () => fetch.mock.calls.filter(({ arguments: [, options] }) => options?.method === 'PUT')
    .map(({ arguments: [, options] }) => JSON.parse(options.body).fields);

  editor.section = initial.section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  // The fixture's server echoes no fields, so the second save sends the list the panel set.
  contexts[0].setFields([headline, lead]);
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.deepEqual(sent(), [[headline], [headline, lead]]);
});
