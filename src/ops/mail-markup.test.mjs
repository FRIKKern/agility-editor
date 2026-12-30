import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const heading = (id, anchor) => ({ id, type: 'heading', content: { heading: 'Updates', anchor } });
const action = (href) => ({ id: 'jump', type: 'action', content: { label: 'Read more', href } });
// The validator also accepts older HTML with unstyled links.
const next = { id: 'jump', type: 'paragraph', content: { text: 'Read more' } };
const rawMail = (nodes) => renderMailHtml(nodes).replaceAll(' dir="auto"', '')
  .replace('<p>Read more</p>', '<a href="/next">Read more</a>');
const figure = { id: 'figure', type: 'image', content: { src: '/image', alt: 'A map' } };
const codes = (html) => validateMailHtml(html).findings.map(({ code }) => code);

test('reports alt text of only spaces with the same wording as the renderer; empty alt is decorative', () => {
  const decorative = renderMailHtml([figure]).replace('alt="A map"', 'alt=""');
  assert.deepEqual(validateMailHtml(decorative), { ok: true, findings: [] });
  const html = renderMailHtml([figure]).replace('alt="A map"', 'alt=" \u00a0"');
  assert.deepEqual(validateMailHtml(html), {
    ok: false, findings: [{ code: 'mail-alt', path: 'rows[0]', message: 'A figure needs nonempty alt text.' }],
  });
});

test('invalid URLs and duplicate anchors are reported in either row order', () => {
  const first = heading('first', 'chapter');
  const second = heading('second', 'chapter');
  const raw = rawMail([first, heading('second', 'unique'), next])
    .replace('id="unique"', 'id="chapter"').replace('href="/next"', 'href="bad url"');
  assert.deepEqual(codes(raw), ['duplicate-anchor', 'mail-url']);
  assert.throws(() => renderMailHtml([first, action('bad url'), second]), {
    code: 'mail-url', findings: [
      { code: 'mail-url', path: 'rows[1]', message: 'the URL is outside the allowed mail URL schemes' },
      { code: 'duplicate-anchor', path: 'rows[2]', message: 'Anchor "chapter" has multiple targets' },
    ],
  });
});

test('looks up the URL-serialized fragment before decoding it', () => {
  const encoded = heading('first', '%C3%A9');
  const decoded = heading('second', 'é');
  const jump = action('#é');
  const html = rawMail([encoded, next]).replace('href="/next"', 'href="#é"');
  assert.match(html, / id="%C3%A9"/);
  assert.deepEqual(codes(html), []);
  assert.deepEqual(codes(renderMailHtml([encoded, jump])), []);
  assert.deepEqual(codes(renderMailHtml([decoded, jump])), []);

  const both = renderMailHtml([encoded, decoded, heading('third', 'unique'), jump]);
  assert.deepEqual(codes(both.replace('id="unique"', 'id="é"')), ['duplicate-anchor']);
  assert.deepEqual(codes(both.replace('id="unique"', 'id="%C3%A9"')), ['duplicate-anchor', 'ambiguous-anchor']);
});

test('rejects forbidden mail IDs and legacy anchor names without fragment links', () => {
  const base = rawMail([heading('first', 'chapter'), next]);
  const forbidden = ['', 'two words', 'two\u00a0words', 'two\x00words', 'two\x1fwords', 'two\x7fwords',
    'two\x85words', 'two\x9fwords', 'two\rwords', 'two&#13;words'];
  for (const value of forbidden) {
    const byId = base.replace('id="chapter"', `id="${value}"`);
    const byName = base.replace('<h2>', `<a name="${value}"></a><h2>`);
    for (const [attribute, html] of [['id', byId], ['name', byName]]) {
      const context = `${attribute}=${JSON.stringify(value)}`;
      const result = validateMailHtml(html);
      assert.equal(result.ok, false, context);
      assert.deepEqual(result.findings.map(({ code, path }) => [code, path]), [['mail-anchor', 'rows[0]']], context);
    }
  }
});

test('decodes scheme separators and fragment markers in mail attributes', () => {
  const base = rawMail([heading('first', 'chapter'), next, figure]);
  for (const colon of ['&#58;', '&#X3A;', '&colon;']) {
    const linked = base.replace('href="/next"', 'href="&num;a%3Ab"');
    assert.deepEqual(codes(linked.replace('id="chapter"', `id="a${colon}b"`)), [], colon);
    assert.deepEqual(codes(linked.replace('<h2>', `<a name="a${colon}b"></a><h2>`)), [], colon);
    assert.deepEqual(codes(base.replace('href="/next"', `href="other${colon}value"`)), ['mail-url'], colon);
    assert.deepEqual(codes(base.replace('src="/image"', `src="other${colon}value"`)), ['mail-url'], colon);
  }
  assert.deepEqual(codes(base.replace('src="/image"', 'src="https&colon;&sol;&sol;example.test/image"')), []);
  assert.deepEqual(codes(base.replace('href="/next"', 'href="&sol;&sol;example.test"')), ['mail-url']);
  const quoted = base.replace('id="chapter"', 'id="a&apos;b"').replace('href="/next"', 'href="&num;a&#39;b"');
  assert.deepEqual(codes(quoted), []);
});
