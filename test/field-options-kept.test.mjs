import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { readDraftBody } from '../scripts/lib/draft.mjs';
import { barkpark, fullPage, theirDraft } from '../test-support/barkpark-rows.mjs';
import { view } from '../test-support/held-saves.mjs';

const field = options => ({ name: 'lead', title: 'Lead', type: 'text', options });
const deep = Array.from({ length: 100 }).reduce(value => [value], 'Last choice');
const refused = /can’t copy all the field data/;
const mount = options => mountAgilityEditor(view.document.body, options);

for (const draft of [true, false]) {
  test(draft ? 'Save cannot erase deep options' : 'deep options alone cannot start a draft', async t => {
    const page = { ...fullPage(), fields: [field(deep)] };
    const before = draft ? { ...page, _id: 'drafts.story' } : null;
    const server = barkpark({ published: page, draft: before });
    const opened = mount({ barkpark: server.options });
    const app = await opened.catch(() => null);
    if (app) {
      t.after(() => app.destroy());
      assert.equal(app.dirty, false);
      await app.save();
    }
    assert.deepEqual(server.rows.draft?.fields, before?.fields);
    assert.equal(server.posts().length, 0);
    await assert.rejects(opened, refused);
  });
}

test('a refused reopen leaves the author’s edit and the old revision in place', async t => {
  const server = barkpark();
  const app = await mount({ barkpark: server.options });
  t.after(() => app.destroy());
  assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } }));
  const before = app.editor.section, rev = app.editor.rev;
  server.rows.draft = { ...theirDraft(), fields: [{ ...field(['One']), extra: deep }] };
  await assert.rejects(app.reopen({ discard: true }), refused);
  assert.deepEqual(app.editor.section, before);
  assert.equal(app.editor.rev, rev);
  assert.equal(app.dirty, true);
  assert.equal(server.posts().length, 0);
});

test('a refused reopen without a store keeps the author’s edit and the fields', async t => {
  const app = await mount({ fields: [field([]), { ...field(['Stay']), name: 'next' }] });
  t.after(() => app.destroy());
  app.editor.fields[0].options.push(deep);
  await app.save();
  assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } }));
  await assert.rejects(app.reopen({ discard: true }), refused);
  assert.equal(app.editor.section.blocks.find(({ id }) => id === 'p1').text, 'Mine');
  assert.equal(app.dirty, true);
  assert.ok(app.editor.undo());
  assert.ok(app.editor.redo());
  const { fields } = await app.save();
  assert.deepEqual(fields.map(({ name }) => name), ['lead', 'next']);
  assert.deepEqual(fields[1].options, ['Stay']);
});

test('a page opens when the app’s own options point back to themselves', async t => {
  const options = [];
  options.push(options);
  const app = await mount({ fields: [field(options)] });
  t.after(() => app.destroy());
  assert.equal(app.dirty, false);
});

test('a save without fields cannot drop options beyond the shared limit', () => {
  const fields = [field(Array(249_999).fill(0)), { ...field(['One']), name: 'next' }];
  const result = readDraftBody({ section: fullPage().sections[0] }, fields);
  assert.match(result.error ?? '', refused);
  assert.equal(result.fields, undefined);
});
