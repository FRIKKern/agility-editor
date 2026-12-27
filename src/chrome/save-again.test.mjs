// A page that is stored in Barkpark is never saved again by itself.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

test('a page with a Barkpark draft is not tried again, whatever the refusal', async (t) => {
  const { doc, editor, elements, initial, fetch } = standaloneFixture(t);
  let saves = 0, loads = 0;
  Object.assign(editor, { draftStore: { async load() { loads += 1; return initial; },
    async save() { saves += 1; throw Object.assign(new Error('Barkpark had a problem.'), { status: 503 }); } } });
  await bootStandalone(editor);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  editor.section = structuredClone(initial.section);
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  equal(elements.get('draft-error').textContent, 'Draft not saved. Your edits are still here. Barkpark had a problem.');
  t.mock.timers.tick(3600000);
  doc.defaultView.dispatchEvent(new Event('online'));
  await setImmediate();
  deepEqual([saves, loads, fetch.mock.callCount()], [1, 1, 0]);
  ok(!elements.get('retry-save').hidden);
});
