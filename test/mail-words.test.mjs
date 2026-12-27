import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from '../src/chrome/tui-project.js';
import { createRichTextEditor } from '../src/core/rich-text-editor.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderMailArticle, renderMailHtml, validateMailHtml } from '../src/ops/mail-render.js';
import { renderTuiFrame, validateTuiFrame } from '../src/ops/tui-render.js';

const a = 'https://example.org', b = 'https://example.org/sol';
const link = href => ({ type: 'link', href });
const italic = { type: 'italic' };
const run = (text, ...marks) => ({ type: 'text', text, marks });
const block = content => ({ id: 'p', type: 'paragraph', content });

function summer(more = false) {
  const edit = createRichTextEditor(more ? 'SommerSol og Sol' : 'Sommer');
  edit.setLink(0, 6, a);
  edit.toggleItalic(2, 4);
  if (more) {
    edit.setLink(6, 9, b);
    edit.setLink(13, 16, b);
  }
  const saved = edit.serialize();
  assert.deepEqual(saved.blocks[0].content, [
    run('So', link(a)), run('mm', italic, link(a)), run('er', link(a)),
    ...(more ? [run('Sol', link(b)), run(' og '), run('Sol', link(b))] : []),
  ]);
  return block(saved);
}

function terminal(paragraph) {
  const section = { type: 'section', id: 's', blocks: [paragraph] };
  const { panes, blocks } = project(section, { cols: 80, readOnly: true }, undefined);
  assert.equal(panes.length, 1);
  const frame = renderTuiFrame(panes, { cols: 80, sectionId: 's', focusId: 'p' });
  const rows = frame.split('\n').slice(1, -1).map(row => row.slice(1, -1).trim());
  return { frame, rows, spec: { blocks, focusId: 'p' } };
}

test('Terminal prints an address per uninterrupted link, including two separated visits to the same URL', () => {
  for (const more of [false, true]) {
    const { rows, frame, spec } = terminal(summer(more));
    assert.deepEqual(rows, more ? ['SommerSol og Sol', '', a, '', b, '', b] : ['Sommer', '', a]);
    assert.deepEqual(spec.blocks[0].detail, more ? [a, b, b] : [a]);
    assert.deepEqual(validateTuiFrame(frame, 80, spec), []);
  }
});

test('the preview check rejects the old three-address frame for one split link', () => {
  const { frame, rows, spec } = terminal(summer());
  assert.deepEqual(rows.slice(0, 3), ['Sommer', '', a]);
  const [top, title, gap, url] = frame.split('\n');
  const old = [top, title, gap, url, gap, url, gap, url, frame.split('\n').at(-1)].join('\n');
  assert.deepEqual(validateTuiFrame(old, 80, { blocks: [{ ...spec.blocks[0], detail: [a, a, a] }] }), []);
  assert.deepEqual(validateTuiFrame(old, 80, spec).map(item => item.code), ['detail']);
});

test('plain mail appends the address after the whole word and respects both kinds of link boundary', () => {
  const single = summer(), several = summer(true), before = structuredClone(several);
  assert.equal(renderMailPlainText({ blocks: [single] }), 'Sommer (' + a + ')');
  const words = 'Sommer (' + a + ')Sol (' + b + ') og Sol (' + b + ')';
  assert.equal(renderMailPlainText({ blocks: [several] }), words);
  assert.deepEqual(several, before);
});

test('a marked space belongs to its link and a split URL that labels itself is printed once', () => {
  const edit = createRichTextEditor('Sol og regn');
  edit.setLink(0, 11, a);
  edit.toggleItalic(3, 4);
  const weather = edit.serialize();
  assert.deepEqual(weather.blocks[0].content,
    [run('Sol', link(a)), run(' ', italic, link(a)), run('og regn', link(a))]);
  const url = createRichTextEditor(a);
  url.setLink(0, a.length, a);
  url.toggleItalic(0, 5);
  const saved = url.serialize();
  assert.deepEqual(saved.blocks[0].content, [run('https', italic, link(a)), run('://example.org', link(a))]);
  assert.equal(renderMailPlainText({ blocks: [block(weather), block(saved)] }), 'Sol og regn (' + a + ')\n\n' + a);
});

test('plain mail keeps marked spaces within the quote budget', () => {
  const count = 15_624;
  const content = ['A', ...Array(count).fill(run(' ', italic)), 'B'];
  assert.equal(renderMailPlainText({ blocks: [{ type: 'quote', content }] }), 'A' + ' '.repeat(count) + 'B');
});

function tables(content) {
  const nodes = [{ id: 'p', type: 'paragraph', content: { content } }];
  return [renderMailHtml(nodes), renderMailArticle(nodes).html];
}

test('mail keeps an italic run whose escaped text exceeds a million characters', () => {
  const count = 166_667;
  const saved = { blocks: [{ type: 'paragraph', content: [run('"'.repeat(count), italic)] }] };
  for (const html of tables(saved)) assert.ok(html.includes('<em>' + '&quot;'.repeat(count) + '</em>'));
});

for (const marked of [false, true]) {
  test('mail keeps the saved line break ' + (marked ? 'after italicising the first word' : 'without marks'), () => {
    const saved = createRichTextEditor('Mandag\nTirsdag').serialize();
    assert.deepEqual(saved.blocks[0].content, [run('Mandag\nTirsdag')]);
    const edit = createRichTextEditor(saved);
    if (marked) edit.toggleItalic(0, 6);
    const again = edit.serialize();
    assert.deepEqual(again.blocks[0].content,
      marked ? [run('Mandag', italic), run('\nTirsdag')] : [run('Mandag\nTirsdag')]);
    assert.equal(renderMailPlainText({ blocks: [block(again)] }), 'Mandag\nTirsdag');
    const words = (marked ? '<em>Mandag</em>' : 'Mandag') + '<br>Tirsdag';
    for (const html of tables(again)) {
      assert.ok(html.includes(' data-rich="true" dir="auto">' + words + '</p>'));
      assert.equal(validateMailHtml(html).ok, true);
    }
  });
}

test('each break survives inside a linked italic run and both text and URL are escaped once', () => {
  const text = 'A & <br>\n\nB', href = a + '/?a=1&b=2';
  const edit = createRichTextEditor(text);
  edit.setLink(0, text.length, href);
  edit.toggleItalic(0, text.length);
  const saved = edit.serialize();
  assert.deepEqual(saved.blocks[0].content, [run(text, italic, link(href))]);
  assert.equal(renderMailPlainText({ blocks: [block(saved)] }), text + ' (' + href + ')');
  for (const html of tables(saved)) {
    assert.ok(html.includes('<a href="https://example.org/?a=1&amp;b=2"><em>A &amp; &lt;br&gt;<br><br>B</em></a>'));
    assert.equal(validateMailHtml(html).ok, true);
  }
});

test('the mail check rejects a literal newline in place of a rich break', () => {
  const edit = createRichTextEditor('Mandag|Tirsdag');
  edit.toggleItalic(0, 6);
  for (const html of tables(edit.serialize())) {
    const old = html.replace('</em>|Tirsdag', '</em>\nTirsdag');
    assert.ok(old.includes(' data-rich="true" dir="auto"><em>Mandag</em>\nTirsdag</p>'));
    assert.equal(validateMailHtml(old.replace('</em>\n', '</em><br>')).ok, true);
    assert.equal(validateMailHtml(old).ok, false);
  }
});
