import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { mailFrameDoc } from './mail-frame.js';

test('the mail allowlist rejects target on either form of link', () => {
  for (const href of ['/notes', 'https://example.test/notes']) {
    const html = renderMailHtml([{ id: 'notes', type: 'action', content: { href, label: 'Notes' } }]);
    const link = `<a href="${href}"`;
    assert.ok(html.includes(link));
    for (const opening of [`${link} target="_self"`, `<a target="_self" href="${href}"`]) {
      const result = validateMailHtml(html.replace(link, opening));
      assert.equal(result.ok, false);
      assert.deepEqual(result.findings.map(({ code }) => code), ['mail-markup']);
    }
  }
});

test('the frame strips raw link targets before adding its own fragment target', () => {
  const raw = '<a href="/notes" target="_self">Notes</a>' +
    '<a\tTARGET = _self href="#chapter" target=\'_parent\'>Chapter</a>' +
    '<a title="contains target=_self" href="/index" target>Index</a>';
  const clean = '<a href="/notes">Notes</a>' +
    '<a href="about:srcdoc#chapter" target="_self">Chapter</a>' +
    '<a title="contains target=_self" href="/index">Index</a>';
  assert.ok(mailFrameDoc(raw).endsWith(`${clean}</body></html>`));
});
