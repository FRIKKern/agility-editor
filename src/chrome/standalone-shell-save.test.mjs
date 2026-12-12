import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { pressReset, standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

test('a failed save keeps the working draft and retry sends its latest local fields and section', async (t) => {
  const { doc, editor, elements, initial, fetch } = fixture(t);
  const retry = elements.get('retry-save');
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
  assert.equal(retry.hidden, false);
  assert.equal(elements.get('check').attributes.get('disabled'), true);
  assert.equal(editor.hasAttribute('draft-unsaved'), true);
  assert.equal(canUnload(), false);

  assert.deepEqual(editor.selected, []);
  retry.focus();
  retry.dispatchEvent(new Event('action'));
  assert.equal(canUnload(), false);
  await setImmediate();
  const [path, options] = fetch.mock.calls[2].arguments;
  assert.equal(path, '/api/draft');
  assert.deepEqual(JSON.parse(options.body), { section, fields: [{ name: 'title', title: 'Title', type: 'string' }],
    rev: initial.rev });
  assert.equal(editor.section, section);
  assert.equal(editor.rev, '2');
  assert.equal(elements.get('draft-error').textContent, 'Saved.', 'the retry says it worked');
  assert.equal(elements.get('draft-error').hasAttribute('data-saving'), true, 'in the page colour, not as an error');
  assert.equal(retry.hidden, true);
  assert.equal(doc.activeElement, editor, 'focus returns to the editor with no selected block');
  assert.equal(elements.get('check').attributes.get('disabled'), false);
  assert.equal(editor.hasAttribute('draft-unsaved'), false);
  assert.equal(canUnload(), true);
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(elements.get('draft-error').textContent, '', 'once: the next save says nothing again');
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

test('a revision conflict on Retry focuses the status and keeps local edits until reset or reload', async (t) => {
  const { doc, editor, elements, initial, fetch } = fixture(t);
  const retry = elements.get('retry-save');
  const status = elements.get('draft-error');
  const canUnload = () => doc.defaultView.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await bootStandalone(editor);
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError('Failed to fetch'); });

  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Local heading';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(retry.hidden, false);
  retry.focus();

  fetch.mock.mockImplementationOnce(async (path, options) => {
    assert.equal(path, '/api/draft');
    assert.equal(options?.method, 'PUT');
    assert.equal(JSON.parse(options.body).rev, initial.rev);
    return Response.json({ error: 'Rev conflict' }, { status: 409 });
  });

  retry.dispatchEvent(new Event('action'));
  assert.equal(doc.activeElement, retry);
  assert.equal(status.textContent, 'Saving…');
  editor.dispatchEvent(new CustomEvent('bp-agility:error', { detail: { message: 'Editor is readonly' } }));
  assert.equal(status.textContent, 'Saving…');
  await setImmediate();
  assert.equal(status.textContent, 'This page changed somewhere else, so your last edit wasn’t saved.');
  assert.equal(editor.getAttribute('draft-unsaved'), 'conflict', 'Publish request waits for Load');
  assert.equal(retry.hidden, true);
  assert.equal(doc.activeElement, status);
  assert.equal(canUnload(), false);
  retry.dispatchEvent(new Event('action'));
  section.blocks[0].heading = 'Another local edit';
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(editor.section, section);
  assert.equal(editor.rev, initial.rev);
  pressReset(elements);
  await setImmediate();
  assert.equal(editor.rev, '3');
  assert.equal(elements.get('draft-error').textContent, '');
  assert.equal(canUnload(), true);
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(fetch.mock.callCount(), 5);
});

/** Keeps the conflict's parts as the shell makes them: each by its id, and its dialog. @param {any} doc */
function madeParts(doc) {
  /** @type {Map<string, any>} */ const made = new Map();
  const create = doc.createElement;
  doc.createElement = (/** @type {string} */ tag) => {
    const node = create(tag);
    const set = node.setAttribute.bind(node);
    node.setAttribute = (/** @type {string} */ name, /** @type {string} */ value) => {
      if (name === 'id') made.set(value, node);
      set(name, value);
    };
    if (tag === 'ui-dialog') made.set('dialog', node);
    return node;
  };
  return made;
}

test('Load the newer version after a conflict replaces the page with the server’s, ends Undo, and saves again',
  async (t) => {
    const { doc, editor, elements, initial, fetch } = fixture(t);
    const made = madeParts(doc);
    const status = elements.get('draft-error');
    await bootStandalone(editor);
    const newer = { section: structuredClone(initial.section), rev: '5' };
    newer.section.blocks[0].heading = 'Saved in another tab';
    fetch.mock.mockImplementationOnce(async () => Response.json({ error: 'Rev conflict' }, { status: 409 }));
    const section = structuredClone(initial.section);
    section.blocks[0].heading = 'Local heading';
    editor.section = section;
    editor.dispatchEvent(new Event('bp-agility:ops'));
    await setImmediate();
    assert.equal(made.get('load-newer').hidden, false);
    assert.match(status.textContent, /^This page changed somewhere else/);

    fetch.mock.mockImplementationOnce(async (path, options) => {
      assert.deepEqual([path, options], ['/api/draft', undefined]);
      return Response.json(newer);
    });
    made.get('load-newer').dispatchEvent(new Event('action'));
    assert.equal(made.get('dialog').open, true);
    let focused = '';
    editor.focusBlock = (id) => { focused = id; return true; };
    made.get('dialog').dispatchEvent(new CustomEvent('openchange', {
      detail: { value: false, returnValue: 'load' } }));
    await setImmediate();
    await setImmediate();
    assert.deepEqual(editor.section, newer.section);
    assert.equal(editor.rev, '5');
    assert.equal(status.textContent, '');
    assert.equal(made.get('load-newer').hidden, false, 'the wrap, not the button, hides');
    assert.equal(editor.getAttribute('draft-unsaved'), false);
    assert.equal(focused, 'h1');
    assert.equal(elements.get('check').attributes.get('disabled'), false);

    editor.dispatchEvent(new Event('bp-agility:ops'));
    await setImmediate();
    assert.equal(JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).rev, '5', 'the next save builds on it');
  });

test('a load that fails after a conflict keeps the page and the conflict, and says why', async (t) => {
  const { doc, editor, elements, initial, fetch } = fixture(t);
  const made = madeParts(doc);
  await bootStandalone(editor);
  fetch.mock.mockImplementationOnce(async () => Response.json({ error: 'Rev conflict' }, { status: 409 }));
  const section = structuredClone(initial.section);
  section.blocks[0].heading = 'Local heading';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  fetch.mock.mockImplementationOnce(async () => { throw new TypeError('Failed to fetch'); });
  editor.focusBlock = () => assert.fail('focus stays');
  made.get('dialog').dispatchEvent(new CustomEvent('openchange', { detail: { value: false, returnValue: 'load' } }));
  await setImmediate();
  await setImmediate();
  assert.equal(editor.section, section);
  assert.equal(elements.get('draft-error').textContent, 'Could not load the newer version. The page is unchanged. '
    + 'Couldn’t reach the editor’s server. Try again in a moment. '
    + 'This page changed somewhere else, so your last edit wasn’t saved.');
  assert.equal(editor.getAttribute('draft-unsaved'), 'conflict');
});
