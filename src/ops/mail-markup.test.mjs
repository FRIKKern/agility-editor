import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const heading = (id, anchor) => ({ id, type: 'heading', content: { heading: 'Updates', anchor } });
const action = (href) => ({ id: 'jump', type: 'action', content: { label: 'Read more', href } });
const utf8 = (html) => Buffer.from(html, 'utf8').toString('utf8');
const codes = (html) => validateMailHtml(html).findings.map(({ code }) => code);

test('validates anchor targets before and after UTF-8 encoding', () => {
  const first = heading('first', '\uD800');
  const second = heading('second', '\uFFFD');
  const raw = renderMailHtml([heading('first', 'chapter'), second]).replace('id="chapter"', 'id="\uD800"');
  assert.deepEqual(codes(utf8(raw)), ['duplicate-anchor']);
  assert.deepEqual(codes(raw), codes(utf8(raw)));
  assert.throws(() => renderMailHtml([first, second]), { code: 'duplicate-anchor' });

  const html = renderMailHtml([first, action('#\uD800'), { ...action('#%EF%BF%BD'), id: 'encoded' }]);
  assert.equal(html, utf8(html));
  assert.match(html, / id="\uFFFD"/u);
  assert.deepEqual(codes(utf8(html)), []);
});

test('renders and compares block IDs in the same form as the UTF-8 ledger', () => {
  const first = heading('\uD800', 'chapter');
  const second = heading('\uFFFD', 'next');
  const expectedSpec = { entries: [{ id: first.id, boundFieldRefs: [] }] };
  const html = renderMailHtml([first], { expectedSpec });
  assert.match(html, / data-block-id="\uFFFD"/u);
  assert.equal(html, utf8(html));
  assert.equal(validateMailHtml(utf8(html), expectedSpec).ok, true);
  assert.throws(() => renderMailHtml([first, second]), { code: 'mail-block-id' });
});

test('invalid URLs and duplicate anchors are reported in either row order', () => {
  const first = heading('first', 'chapter');
  const second = heading('second', 'chapter');
  const raw = renderMailHtml([first, heading('second', 'unique'), action('/next')])
    .replace('id="unique"', 'id="chapter"').replace('href="/next"', 'href="bad url"');
  assert.deepEqual(codes(raw), ['duplicate-anchor', 'mail-url']);
  assert.throws(() => renderMailHtml([first, action('bad url'), second]), {
    code: 'mail-url', findings: [
      { code: 'mail-url', path: 'rows[1]', message: 'the URL is outside the allowed mail URL schemes' },
      { code: 'duplicate-anchor', path: 'rows[2]', message: 'Anchor "chapter" has multiple targets' },
    ],
  });
});

test('control characters and missing URLs do not hide duplicate anchors', () => {
  const first = heading('first', 'chapter');
  const second = heading('second', 'chapter');
  const unique = heading('second', 'unique');
  for (const href of ['bad\u0000url', null]) {
    for (const actionFirst of [true, false]) {
      const rows = (link, lastHeading) => actionFirst ? [link, first, lastHeading] : [first, lastHeading, link];
      const html = renderMailHtml(rows(action('/next'), unique))
        .replace('id="unique"', 'id="chapter"').replace('href="/next"', `href="${href ?? ''}"`);
      const expected = actionFirst ? ['mail-url', 'duplicate-anchor'] : ['duplicate-anchor', 'mail-url'];
      assert.deepEqual(codes(html), expected);
      assert.throws(() => renderMailHtml(rows(action(href), second)), (error) => {
        assert.ok(error instanceof Error && 'findings' in error && Array.isArray(error.findings));
        assert.deepEqual(error.findings.map(({ code }) => code), expected);
        return true;
      });
    }
  }
});

test('fragment decoding replaces invalid UTF-8 and keeps malformed percent escapes literal', () => {
  for (const [fragment, anchor] of [['%FF', '\uFFFD'], ['%FF-café%zz', '\uFFFD-café%zz']]) {
    const html = renderMailHtml([heading('first', anchor), action(`#${fragment}`)]);
    assert.ok(html.includes(`href="#${fragment}"`));
    assert.deepEqual(validateMailHtml(html), { ok: true, findings: [] });
  }
});

test('fragment decoding preserves an encoded leading byte order mark', () => {
  const html = renderMailHtml([heading('first', 'chapter'), action('#chapter')])
    .replace('href="#chapter"', 'href="#%EF%BB%BFchapter"');
  assert.deepEqual(codes(html), ['broken-anchor']);
  assert.deepEqual(codes(html.replace('id="chapter"', 'id="\uFEFFchapter"')), []);
});
