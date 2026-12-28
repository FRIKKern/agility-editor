import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { readingOrder } from '../src/model/place.js';
import { addBack, addNew, document, lost, mountBindingPanel, press } from '../test-support/field-back-page.mjs';
import { initialPage, service } from '../test-support/field-flow-service.mjs';

const { mountAgilityEditor } = await import('../src/element/sdk.js');
const fallback = 'Opening hours';

async function open(t, binding = { field: 'intro', fallback }, fields = []) {
  const section = lost();
  section.blocks[0].binding = binding;
  const server = service({ ...initialPage(), sections: [section], readingOrder: readingOrder(section), fields });
  const root = document.createElement('main');
  document.body.replaceChildren(root);
  const app = await mountAgilityEditor(root, { barkpark: server.options });
  t.after(() => app.destroy());
  return { app, server };
}

function heading(editor, page) {
  deepEqual(editor.section.blocks[0].binding, page.sections[0].blocks[0].binding);
  const web = renderPageShape({ ...page, draft: false });
  equal(web.status, 200);
  const doc = new DOMParser().parseFromString(web.html, 'text/html');
  return {
    canvas: editor.querySelector('[data-block-id=h1] h1').textContent,
    saved: page.sections[0].blocks[0].binding,
    published: doc.querySelector('h1[data-block=h1]')?.textContent,
    title: web.title,
  };
}

test('Add field back keeps the heading on the canvas and the published page through Undo, Redo and reopen', async t => {
  const { app, server } = await open(t);
  const expected = { canvas: fallback, saved: { field: 'intro', fallback }, published: fallback, title: fallback };
  deepEqual(heading(app.editor, server.page), expected);
  async function save(names) {
    await app.save();
    deepEqual(server.page.fields.map(field => field.name), names);
    deepEqual(server.page.values, {});
    return heading(app.editor, server.page);
  }
  await addBack(app.editor, 'h1', 'intro');
  const added = await save(['intro']);
  equal(app.undo(), true);
  const undone = await save([]);
  equal(app.redo(), true);
  const redone = await save(['intro']);
  await app.reopen();
  deepEqual(app.editor.fields.map(field => field.name), ['intro']);
  const reopened = heading(app.editor, server.page);
  deepEqual({ added, undone, redone, reopened },
    { added: expected, undone: expected, redone: expected, reopened: expected });
});

test('Add field back remembers the field title and keeps even an empty fallback on the block', async t => {
  const editor = document.createElement('bp-agility');
  document.body.replaceChildren(editor);
  const section = lost();
  section.blocks[0].binding = { field: 'intro', mode: 'text', fallback: '' };
  editor.section = section;
  const fields = [{ name: 'intro', title: 'Hours', type: 'string' }];
  const panel = mountBindingPanel(editor, document.body, { fields });
  t.after(() => panel.destroy());
  panel.load({ section, fields: [] });
  await addBack(editor, 'h1', 'intro');
  deepEqual(panel.fields, fields);
  deepEqual(editor.section.blocks[0].binding, { field: 'intro', mode: 'text', fallback: '' });
});

test('adding the missing field on another block leaves each block its own words', async t => {
  const { app, server } = await open(t);
  await addNew(app.editor, 'a1', 'intro', 'Intro');
  const page = await app.save();
  deepEqual(page.fields.map(field => field.name), ['intro']);
  deepEqual(page.section.blocks.find(b => b.id === 'a1').binding, { field: 'intro' });
  deepEqual(heading(app.editor, server.page),
    { canvas: fallback, saved: { field: 'intro', fallback }, published: fallback, title: fallback });
});

test('Add field back does not invent a fallback', async t => {
  const { app } = await open(t, { field: 'intro' });
  await addBack(app.editor, 'h1', 'intro');
  const page = await app.save();
  deepEqual(page.fields.map(field => field.name), ['intro']);
  deepEqual(page.section.blocks[0].binding, { field: 'intro' });
});

test('choosing another field leaves the old fallback behind', async t => {
  const { app } = await open(t, undefined, [{ name: 'other', title: 'Other', type: 'string' }]);
  app.editor.select(['h1']);
  const picker = document.querySelector('ui-select[aria-label="Document field"]');
  picker.value = 'other';
  picker.dispatchEvent(new Event('valuechange'));
  await Promise.resolve();
  await press(app.editor, 'h1', 'Fill this block');
  deepEqual((await app.save()).section.blocks[0].binding, { field: 'other' });
});
