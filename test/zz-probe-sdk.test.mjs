import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import '../test-support/paper-app.mjs';
import { answering } from '../test-support/save-answers.mjs';

test('PROBE sdk unsaved while a save is on its way and the edit is undone', { todo: 'probe' }, async (t) => {
  const { options } = answering();
  let done;
  const sent = new Promise((resolve) => { done = resolve; });
  const request = async (url, init) => {
    if (init.method !== 'POST') return options.request(url, init);
    await options.request(url, init);
    done();
    return new Promise(() => {});
  };
  const doc = document;
  const host = doc.createElement('div');
  doc.body.append(host);
  const app = await mountAgilityEditor(host, { barkpark: { ...options, request } });
  t.after(app.destroy);
  assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'One' } }, 'Edited'));
  app.save().catch(() => {});
  await sent;
  assert.equal(app.undo(), true);
  assert.equal(app.unsaved, true, `unsaved ${app.unsaved}, dirty ${app.dirty}`);
});
