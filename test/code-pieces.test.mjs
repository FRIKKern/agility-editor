import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { project } from '../src/chrome/tui-project.js';
import { unsavedWords } from '../src/chrome/unsaved-words.js';
import { readerState } from '../src/model/bound-display.js';
import { createM1Page } from '../src/model/m1-page.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { transformWebToMail } from '../src/ops/mail-transform.js';
import { renderTuiFrame, validateTuiFrame } from '../src/ops/tui-render.js';

const { document } = new JSDOM().window;
const pieces = [{ type: 'text', value: '  if (a < b) {\n' }, { text: '    print("<i>");' },
  { type: 'code', value: '\n\n  }  ' }];
const code = '  if (a < b) {\n    print("<i>");\n\n  }  ';

function read(props) {
  const section = createM1Page(), fields = [{ name: 'sample', title: 'Sample', type: 'string' }], values = {};
  section.blocks = [section.blocks[0], { id: 'p1', type: 'code', ...props }];
  for (const frame of Object.values(section.layout.frames)) frame.places = { h1: frame.places.h1, p1: frame.places.p1 };
  const draft = { section, fields, values }, before = structuredClone(draft);
  const root = document.createElement('div');
  renderCanvas(root, section, 'wide', { selected: [], lifted: null, fields, values });
  const page = renderPageShape({ id: 'home', draft: false, rev: '1', updatedAt: null,
    sections: [section], fields, values, readingOrder: ['h1', 'p1'] });
  const state = readerState(section, fields, values);
  const mail = transformWebToMail(state.section, state.context);
  const html = renderMailHtml(mail.chunks.flatMap(chunk => chunk.nodes), { expectedSpec: mail.ledger });
  const plain = renderMailPlainText({ ...section, values }, fields);
  const { panes, blocks } = project(state.section, {}, []);
  const frame = renderTuiFrame(panes, { cols: 50 });
  assert.deepEqual(validateTuiFrame(frame, 50, { blocks }), []);
  const copy = unsavedWords(draft, { ...draft, section: { ...section, blocks: [section.blocks[0]] } }).text;
  assert.deepEqual(draft, before);
  return { canvas: root.querySelector('[data-block-id=p1]'), web: JSDOM.fragment(page.html).querySelector('[data-block=p1]'),
    mail: JSDOM.fragment(html).querySelector('[data-block-id=p1]'), plain, frame, copy };
}

for (const key of ['content', 'text']) {
  test('Code in ' + key + ' keeps indentation and literal tags on canvas and page', () => {
    const { canvas, web } = read({ [key]: pieces });
    for (const node of [canvas, web]) {
      assert.equal(node.textContent, code);
      assert.equal(node.querySelector('i'), null);
      assert.equal((node.querySelector('p') ?? node).style.whiteSpace, 'pre-wrap');
    }
  });

  test('Both email parts keep the code in ' + key, () => {
    const { mail, plain } = read({ [key]: pieces });
    assert.equal(mail?.textContent, code);
    assert.equal(mail.querySelector('p').style.whiteSpace, 'pre-wrap');
    assert.equal(plain, 'Welcome\n\n' + code);
  });

  test('Terminal keeps the lines and indentation in ' + key, () => {
    const rows = read({ [key]: pieces }).frame.split('\n').filter(row => row.startsWith('│'));
    assert.deepEqual(rows, code.split('\n').map(line => '│   ' + line.padEnd(45) + '│'));
  });

  test('Copy my edit keeps the outer spaces in ' + key, () => {
    assert.equal(read({ [key]: pieces }).copy, code);
  });
}

test('A second source never adds to code or value', () => {
  for (const key of ['code', 'value']) {
    const primary = { [key]: [{ type: 'text', value: 'first()' }] };
    const result = read({ ...primary, text: pieces }), original = read(primary);
    for (const view of ['canvas', 'web']) {
      assert.equal(result[view].textContent, 'first()');
      assert.equal(result[view].outerHTML, original[view].outerHTML);
    }
    for (const view of ['plain', 'frame', 'copy']) assert.equal(result[view], original[view]);
    assert.equal(result.mail, original.mail);
  }
});

test('Hidden or unfilled code stays out of the reader views and copy', () => {
  for (const props of [{ hidden: true }, { visible: false }, { binding: { field: 'sample', mode: 'text' } }]) {
    const { canvas, web, mail, plain, frame, copy } = read({ content: pieces, ...props });
    for (const text of [canvas.textContent, web?.textContent, mail?.textContent, plain, frame, copy])
      assert.doesNotMatch(text ?? '', /print|if \(/);
  }
});

test('A wide Terminal accepts code ending in a newline beside a picture', () => {
  const section = createM1Page(), cols = 100;
  section.blocks[1] = { id: 'p1', type: 'code', text: [{ type: 'text', value: 'done()\n' }] };
  const { panes, blocks } = project(section, { cols, readOnly: true });
  const frame = renderTuiFrame(panes, { cols, sectionId: section.id });
  assert.match(frame, /│   done\(\) +│  │/);
  assert.deepEqual(validateTuiFrame(frame, cols, { blocks }), []);
});
