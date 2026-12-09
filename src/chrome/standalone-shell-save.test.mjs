import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

test('a failed save keeps the working draft and retry sends its latest local fields and section', async (t) => {
  const { doc, editor, elements, initial, fetch } = fixture(t);
  const canUnload = () => doc.defaultView.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  const seen = [];
  await bootStandalone(editor, [{ id: 'panel', mount: () => (draft) => { seen.push(draft); } }]);
  assert.equal(canUnload(), true);
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError('Failed to fetch'); });
  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Heading to keep';
  editor.section = section;
  const fields = [{ name: 'title', title: 'Title', type: 'string' }];
  editor.fields = fields;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.equal(editor.section, section);
  assert.equal(editor.rev, initial.rev);
  assert.equal(editor.fields[0].name, 'title');
  assert.equal(fetch.mock.callCount(), 2, 'the shell does not reload or reset after failure');
  assert.deepEqual(seen, [initial]);
  assert.match(elements.get('draft-error').textContent, /Draft not saved.*Your edits are still here.*Try again/);
  assert.equal(elements.get('retry-save').hidden, false);
  assert.equal(elements.get('check').attributes.get('disabled'), true);
  assert.equal(canUnload(), false);

  elements.get('retry-save').dispatchEvent(new Event('action'));
  assert.equal(canUnload(), false);
  await setImmediate();
  const [path, options] = fetch.mock.calls[2].arguments;
  assert.equal(path, '/api/draft');
  assert.deepEqual(JSON.parse(options.body), { section, fields: [{ name: 'title', title: 'Title', type: 'string' }],
    rev: initial.rev });
  assert.equal(editor.section, section);
  assert.equal(editor.rev, '2');
  assert.equal(elements.get('draft-error').textContent, '');
  assert.equal(elements.get('retry-save').hidden, true);
  assert.equal(elements.get('check').attributes.get('disabled'), false);
  assert.equal(canUnload(), true);
});

test('a response processing TypeError is reported without calling it a network failure', async (t) => {
  const { editor, elements, fetch } = fixture(t);
  await bootStandalone(editor);
  fetch.mock.mockImplementationOnce(async () => ({
    ok: true, json() { throw new TypeError('Response processing failed'); },
  }));
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.match(elements.get('draft-error').textContent, /Response processing failed/);
});

test('a revision conflict keeps local edits and stops writes until the draft is reset or reloaded', async (t) => {
  const { doc, editor, elements, initial, fetch } = fixture(t);
  const canUnload = () => doc.defaultView.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await bootStandalone(editor);
  fetch.mock.mockImplementationOnce(async (path, options) => {
    assert.equal(path, '/api/draft');
    assert.equal(options?.method, 'PUT');
    assert.equal(JSON.parse(options.body).rev, initial.rev);
    return Response.json({ error: 'Rev conflict' }, { status: 409 });
  });

  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Local heading';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.match(elements.get('draft-error').textContent, /Your edits are still here.*Copy your edits before reloading/);
  assert.equal(elements.get('retry-save').hidden, true);
  assert.equal(canUnload(), false);
  elements.get('retry-save').dispatchEvent(new Event('action'));
  section.blocks[0].heading = 'Another local edit';
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(editor.section, section);
  assert.equal(editor.rev, initial.rev);
  elements.get('reset').dispatchEvent(new Event('click'));
  await setImmediate();
  assert.equal(editor.rev, '3');
  assert.equal(elements.get('draft-error').textContent, '');
  assert.equal(canUnload(), true);
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(fetch.mock.callCount(), 4);
});
