import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { DRAFT_SIZE_HELP, MAX_DRAFT_BYTES } from '../model/draft-size.js';
import { bootStandalone } from './standalone-shell.js';

test('draft PUTs use the UTF-8 byte limit for edits without a changed embedded image', async (t) => {
  const { editor, elements, initial, fetch } = fixture(t);
  await bootStandalone(editor);
  const section = structuredClone(initial.section);
  section.blocks[0].heading = '';
  const room = MAX_DRAFT_BYTES - Buffer.byteLength(JSON.stringify({ section, rev: initial.rev }));
  const atLimit = 'é'.repeat(Math.floor(room / 2)) + 'x'.repeat(room % 2);

  section.blocks[0].heading = atLimit + 'é';
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.ok(elements.get('draft-error').textContent.endsWith(DRAFT_SIZE_HELP));
  assert.equal(fetch.mock.callCount(), 1, 'the initial GET is the only request');
  assert.equal(editor.section, section);

  section.blocks[0].heading = atLimit;
  editor.section = section;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();

  assert.equal(fetch.mock.callCount(), 2);
  const [path, options] = fetch.mock.calls[1].arguments;
  assert.equal(path, '/api/draft');
  assert.equal(options.method, 'PUT');
  assert.equal(Buffer.byteLength(options.body), MAX_DRAFT_BYTES);
  assert.equal(elements.get('draft-error').textContent, 'Saved.', 'a save after a failed one says it worked');
  assert.equal(editor.rev, '2');
});
