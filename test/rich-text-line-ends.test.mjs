import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { renderPageShape } from '@agility/editor/render';
import { createRichTextEditor } from '@agility/editor/rich-text';
import { initialPage, service } from '../test-support/field-flow-service.mjs';
import { view } from '../test-support/held-saves.mjs';

const doc = view.document;
const run = (text, ...marks) => ({ type: 'text', text, marks });
const paragraph = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const italic = { type: 'italic' }, link = { type: 'link', href: '/map' };
const before = { ...link, href: '/go', title: 'Start' };
const after = { ...link, title: 'Directions', data: { zoom: 2 } };

function published(content) {
  const page = initialPage();
  page.sections[0].blocks[1] = { id: 'p1', type: 'paragraph', content };
  const result = renderPageShape({ ...page, draft: false });
  assert.equal(result.status, 200);
  const p = new view.DOMParser().parseFromString(result.html, 'text/html').querySelector('p[data-block=p1]');
  assert.ok(p);
  return p;
}

function history(editor, ...states) {
  assert.deepEqual(editor.serialize(), states.at(-1));
  for (const state of states.slice(0, -1).reverse()) {
    assert.equal(editor.undo(), true);
    assert.deepEqual(editor.serialize(), state);
  }
  assert.equal(editor.undo(), false);
  for (const state of states.slice(1)) {
    assert.equal(editor.redo(), true);
    assert.deepEqual(editor.serialize(), state);
  }
  assert.equal(editor.redo(), false);
}

for (const [name, prefix, marks] of [
  ['link', 'Go\r\n', [link]], ['italic', 'Go\r\n', [italic]], ['both', 'Go\r\n', [italic, link]],
  ['CR', 'Go\r', [link]], ['two lines', 'Go\r\n\r\n', [italic, link]], ['emoji', '🌍\r\n', [link]],
  ['LF', 'Go\n', [italic, link]], ['one line', 'Go ', [italic, link]],
]) {
  test('format the textarea selection and publish it: ' + name, () => {
    const editor = createRichTextEditor(prefix + 'Map'), box = doc.createElement('textarea');
    box.value = editor.text;
    box.setSelectionRange(box.value.indexOf('Map'), box.value.length);
    const { selectionStart: start, selectionEnd: end } = box;
    assert.deepEqual([start, end], name === 'two lines' ? [4, 7] : [3, 6]);
    const lead = box.value.slice(0, start), states = [paragraph(run(box.value))];
    if (marks.includes(italic)) {
      editor.toggleItalic(start, end);
      states.push(paragraph(run(lead), run('Map', italic)));
    }
    if (marks.includes(link)) {
      editor.setLink(start, end, '/map');
      states.push(paragraph(run(lead), run('Map', ...marks)));
    }
    const p = published(editor.serialize());
    assert.deepEqual([...p.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]),
      marks.includes(link) ? [['Map', '/map']] : []);
    assert.deepEqual([...p.querySelectorAll('em')].map(em => em.textContent), marks.includes(italic) ? ['Map'] : []);
    assert.equal(p.textContent, box.value);
    assert.equal(editor.text, box.value);
    history(editor, ...states);
  });
}

test('a split CRLF keeps the first half’s marks and both links on opening', () => {
  const stored = paragraph(run('Go\r', before), run('\nMap', italic, after));
  const original = structuredClone(stored), editor = createRichTextEditor(stored);
  const start = paragraph(run('Go\n', before), run('Map', italic, after));
  assert.deepEqual(editor.serialize(), start);
  assert.deepEqual(stored, original);
  assert.equal(editor.undo(), false);
  editor.toggleItalic(3, 6);
  history(editor, start, paragraph(run('Go\n', before), run('Map', after)));
  const p = published(editor.serialize());
  assert.deepEqual([...p.querySelectorAll('a')].map(a => a.textContent), ['Go\n', 'Map']);
});

test('an LF consumed by a preceding CR leaves no empty link', () => {
  const editor = createRichTextEditor(paragraph(run('Go\r'), run('\n', after), run('Map')));
  assert.deepEqual(editor.serialize(), paragraph(run('Go\nMap')));
  assert.equal(published(editor.serialize()).querySelector('a'), null);
  assert.equal(editor.undo(), false);
});

test('an empty run does not separate CR and LF', () => {
  const editor = createRichTextEditor(paragraph(run('Go\r', before), run(''), run('\nMap', after)));
  assert.equal(editor.text, 'Go\nMap');
  assert.equal(editor.undo(), false);
});

test('appending in a textarea preserves both stored links and their metadata', () => {
  const editor = createRichTextEditor(paragraph(run('Go', before), run('\r\n'), run('Map', italic, after)));
  const box = doc.createElement('textarea');
  box.value = editor.text;
  box.setRangeText('!', box.value.length, box.value.length);
  editor.setText(box.value);
  const saved = word => paragraph(run('Go', before), run('\n'), run(word, italic, after));
  history(editor, saved('Map'), saved('Map!'));
  assert.equal(published(editor.serialize()).querySelector('a[href="/map"] em').textContent, 'Map!');
});

test('setText counts CRLF and CR before comparing or revising', () => {
  const start = paragraph(run('Go\n', before), run('Map', after));
  const editor = createRichTextEditor(start);
  editor.setText('Go\r\nMap');
  assert.equal(editor.undo(), false);
  editor.setText('Go\r\nMap\rHere');
  assert.equal(editor.text, 'Go\nMap\nHere');
  history(editor, start, paragraph(run('Go\n', before), run('Map\nHere', after)));
});

test('setText on an empty editor uses textarea offsets immediately', () => {
  const editor = createRichTextEditor();
  editor.setText('Go\r\nMap');
  const box = doc.createElement('textarea');
  box.value = editor.text;
  box.setSelectionRange(3, 6);
  editor.setLink(box.selectionStart, box.selectionEnd, '/map');
  history(editor, paragraph(run('')), paragraph(run('Go\nMap')), paragraph(run('Go\n'), run('Map', link)));
});

test('empty text', () => {
  const editor = createRichTextEditor('');
  editor.setText('');
  assert.equal(editor.text, '');
  assert.equal(editor.undo(), false);
});

test('unsupported marks and refused links still stop opening', () => {
  for (const mark of [{ type: 'unknown' }, { ...link, href: 'javascript:void(0)' }]) {
    assert.throws(() => createRichTextEditor(paragraph(run('Go\r\nMap', mark))), TypeError);
  }
});

test('Edit paragraph leaves the original alone until an edit, and keeps the edit on conflict', async t => {
  const page = initialPage(), content = paragraph(run('Go\r', before), run('\nMap', after));
  page.sections[0].blocks[1] = { id: 'p1', type: 'paragraph', content };
  const server = service(page), root = doc.body.appendChild(doc.createElement('main'));
  const app = await mountAgilityEditor(root, { barkpark: { ...server.options, request(url, init) {
    if (init.method === 'POST') {
      const [{ patch }] = JSON.parse(init.body).mutations;
      if (patch.ifRevisionID !== server.page.rev) return Response.json({ error: {
        code: 'precondition_failed', details: { expected: patch.ifRevisionID, actual: server.page.rev },
      } }, { status: 412 });
    }
    return server.options.request(url, init);
  } } });
  t.after(() => { app.destroy(); root.remove(); });
  const press = label => root.querySelector('ui-button[aria-label="' + label + '"] [data-slot=button]').click();
  const value = () => app.editor.section.blocks[1].content;
  app.editor.select(['p1']);
  press('Edit paragraph');
  press('Apply paragraph');
  assert.deepEqual([app.unsaved, value(), server.posts.length], [false, content, 0]);
  press('Edit paragraph');
  const box = root.querySelector('textarea[aria-label="Paragraph text"]');
  assert.equal(box.value, 'Go\nMap');
  box.setSelectionRange(3, 6);
  press('Italic');
  press('Apply paragraph');
  const edited = paragraph(run('Go\n', before), run('Map', italic, after));
  assert.deepEqual(value(), edited);
  const other = await server.store.load();
  other.section.blocks[1] = { id: 'p1', type: 'paragraph', text: 'Theirs' };
  await server.store.save(other);
  await assert.rejects(app.save(), { rev: 'aa' });
  assert.deepEqual([server.page.sections[0].blocks[1].text, app.unsaved, value()], ['Theirs', true, edited]);
  app.undo();
  assert.deepEqual(value(), content);
  app.redo();
  assert.deepEqual(value(), edited);
});
