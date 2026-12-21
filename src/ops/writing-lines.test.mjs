import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMailArticle, renderMailHtml, validateMailHtml } from './mail-render.js';
import { paneDetail, renderTuiFrame, validateTuiFrame } from './tui-render.js';

for (const type of ['paragraph', 'quote']) {
  const text = 'First & <br>\nNext line';
  const content = { text, ...(type === 'quote' && { attribution: 'Author' }) };

  test('Email keeps Shift+Enter in a ' + type + ' and escapes typed markup', () => {
    const nodes = [{ id: 'words', type, content }];
    for (const html of [renderMailHtml(nodes), renderMailArticle(nodes).html]) {
      assert.ok(html.includes('First &amp; &lt;br&gt;<br>Next line</p>'));
      assert.equal(validateMailHtml(html).ok, true);
      assert.equal(validateMailHtml(html.replace('<br>', '<br class="extra">')).ok, false);
      assert.equal(validateMailHtml(html.replace('<br>', '<em>break</em>')).ok, false);
    }
  });

  test('Terminal starts a new row for every Shift+Enter in a ' + type, () => {
    const lead = type === 'quote' ? '▎ ' : '';
    for (const words of [text, 'First & <br>\n\nNext line']) {
      const block = { id: 'words', type, ...content, text: words };
      const pane = { id: block.id, type, title: words, block };
      const detail = paneDetail(pane);
      const spec = { blocks: [{ id: pane.id, type, label: words, detail }] };
      const frame = renderTuiFrame([pane]);
      const lines = frame.split('\n').slice(1, -1).map(line => line.slice(1, -1).trim());
      const wanted = words.split('\n').map(row => (lead + row).trim());
      assert.deepEqual(lines.slice(0, wanted.length), wanted);
      assert.deepEqual(detail, type === 'quote' ? ['— Author'] : []);
      assert.deepEqual(validateTuiFrame(frame, 80, spec), []);
      const flat = renderTuiFrame([{ ...pane, title: 'First & <br> Next line' }]);
      assert.ok(validateTuiFrame(flat, 80, spec).length);
    }
  });
}
