import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMailHtml, validateMailHtml } from './mail-render.js';

const heading = (id, anchor) => ({ id, type: 'heading', content: { heading: 'Updates', anchor } });
const action = (href) => ({ id: 'jump', type: 'action', content: { label: 'Read more', href } });
// The validator also accepts raw mail HTML. Seed its unstyled link without using the action renderer.
const next = { id: 'jump', type: 'paragraph', content: { text: 'Read more' } };
const rawMail = (nodes) => renderMailHtml(nodes).replace('<p>Read more</p>', '<a href="/next">Read more</a>');
const figure = { id: 'figure', type: 'image', content: { src: '/image', alt: 'A map' } };
const utf8 = (html) => Buffer.from(html, 'utf8').toString('utf8');
const codes = (html) => validateMailHtml(html).findings.map(({ code }) => code);

test('reports alt text of only spaces with the same wording as the renderer; empty alt is decorative', () => {
  const decorative = renderMailHtml([figure]).replace('alt="A map"', 'alt=""');
  assert.deepEqual(validateMailHtml(decorative), { ok: true, findings: [] });
  const html = renderMailHtml([figure]).replace('alt="A map"', 'alt=" \u00a0"');
  assert.deepEqual(validateMailHtml(html), {
    ok: false, findings: [{ code: 'mail-alt', path: 'rows[0]', message: 'A figure needs nonempty alt text.' }],
  });
});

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
  const expectedSpec = { entries: [{ id: first.id, sourceType: 'heading', boundFieldRefs: [] }] };
  const html = renderMailHtml([first], { expectedSpec });
  assert.match(html, / data-block-id="\uFFFD"/u);
  assert.equal(html, utf8(html));
  assert.equal(validateMailHtml(utf8(html), expectedSpec).ok, true);
  assert.throws(() => renderMailHtml([first, second]), { code: 'mail-block-id' });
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

test('control characters and missing URLs do not hide duplicate anchors', () => {
  const first = heading('first', 'chapter');
  const second = heading('second', 'chapter');
  const unique = heading('second', 'unique');
  for (const href of ['bad\u0000url', null]) {
    for (const actionFirst of [true, false]) {
      const rows = (link, lastHeading) => actionFirst ? [link, first, lastHeading] : [first, lastHeading, link];
      const html = rawMail(rows(next, unique))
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

test('percent-encoded whitespace cannot target a mail ID or legacy anchor name', () => {
  const base = rawMail([heading('first', 'chapter'), next]);
  for (const gap of ['\u00a0', ' ', '\t', '\n', '\r', '\u2003', '\uFEFF']) {
    const slug = `two${gap}words`;
    const attribute = slug.replace('\r', '&#13;');
    const href = `#${encodeURIComponent(slug)}`;
    const linked = base.replace('href="/next"', `href="${href}"`);
    const byId = linked.replace('id="chapter"', `id="${attribute}"`);
    const byName = linked.replace('<h2>', `<a name="${attribute}"></a><h2>`);
    assert.deepEqual(codes(byId), ['mail-anchor', 'broken-anchor'], href);
    assert.deepEqual(codes(byName), ['mail-anchor', 'broken-anchor'], href);
    assert.throws(() => renderMailHtml([heading('first', slug), action(href)]), { code: 'broken-anchor' });
  }
});

test('percent-encoded C0 and C1 controls cannot target mail IDs', () => {
  const base = rawMail([heading('first', 'chapter'), next]);
  for (const control of ['\x00', '\x1f', '\x7f', '\x85', '\x9f']) {
    const slug = `two${control}words`;
    const href = `#${encodeURIComponent(slug)}`;
    const raw = base.replace('id="chapter"', `id="${slug}"`).replace('href="/next"', `href="${href}"`);
    assert.deepEqual(codes(raw), ['mail-anchor', 'broken-anchor'], href);
    assert.throws(() => renderMailHtml([heading('first', slug), action(href)]), { code: 'broken-anchor' });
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
  assert.deepEqual(codes(html.replace('id="chapter"', 'id="\uFEFFchapter"')), ['mail-anchor', 'broken-anchor']);
  assert.deepEqual(codes(html.replace('id="chapter"', 'id="%EF%BB%BFchapter"')), []);
});

test('entity-encoded NBSP reaches anchor and URL validation', () => {
  const base = rawMail([heading('first', 'chapter'), next]);
  for (const entity of ['&nbsp;', '&#160;', '&#xA0;']) {
    const id = base.replace('id="chapter"', `id="a${entity}b"`);
    const name = base.replace('<h2>', `<a name="a${entity}b"></a><h2>`);
    for (const target of [id, name]) {
      assert.deepEqual(codes(target), ['mail-anchor'], entity);
      const linked = target.replace('href="/next"', 'href="#a%C2%A0b"');
      assert.deepEqual(codes(linked), ['mail-anchor', 'broken-anchor'], entity);
    }
    assert.deepEqual(codes(base.replace('href="/next"', `href="#a${entity}b"`)), ['mail-url'], entity);
  }
});

test('entity-encoded whitespace and controls are rejected in targets and URLs', () => {
  const base = rawMail([heading('first', 'chapter'), next, figure]);
  for (const entity of ['&#9;', '&#10;', '&#32;', '&#x09;', '&#x81;', '&Tab;', '&NewLine;', '&ThinSpace;']) {
    assert.deepEqual(codes(base.replace('id="chapter"', `id="a${entity}b"`)), ['mail-anchor'], entity);
    assert.deepEqual(codes(base.replace('<h2>', `<a name="a${entity}b"></a><h2>`)), ['mail-anchor'], entity);
    assert.deepEqual(codes(base.replace('href="/next"', `href="/a${entity}b"`)), ['mail-url'], entity);
    assert.deepEqual(codes(base.replace('src="/image"', `src="/a${entity}b"`)), ['mail-url'], entity);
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

test('applies HTML numeric reference replacements and decodes attributes once', () => {
  const base = rawMail([heading('first', 'chapter'), next]);
  const cases = [
    ['&#0;', '\uFFFD'], ['&#xD800;', '\uFFFD'], ['&#x110000;', '\uFFFD'], ['&#999999999999999999999;', '\uFFFD'],
    ['&#128;', '€'], ['&#x85;', '…'], ['&#x9F;', 'Ÿ'], ['&#x1F43E;', '🐾'], ['&#x10FFFF;', '\u{10FFFF}'],
    ['&copy;', '©'], ['&amp;nbsp;', '&nbsp;'],
  ];
  for (const [entity, decoded] of cases) {
    const linked = base.replace('href="/next"', `href="#${encodeURIComponent(decoded)}"`);
    assert.deepEqual(codes(linked.replace('id="chapter"', `id="${entity}"`)), [], entity);
  }
  assert.deepEqual(codes(base.replace('href="/next"', 'href="/a&amp;nbsp;b"')), []);
});

test('retains markup errors for malformed references and rejects stray names as targets', () => {
  const base = rawMail([heading('first', 'chapter'), next]);
  for (const malformed of ['&unknown;', '&nbsp', '&#160', '&#;', '&#xG0;']) {
    assert.deepEqual(codes(base.replace('id="chapter"', `id="${malformed}"`)), ['mail-markup'], malformed);
    assert.deepEqual(codes(base.replace('href="/next"', `href="/a${malformed}b"`)), ['mail-markup'], malformed);
  }
  const stray = base.replace('<h2>', '<h2 name="a&colon;b">');
  assert.deepEqual(codes(stray), ['mail-markup']);
  assert.deepEqual(codes(stray.replace('href="/next"', 'href="#a:b"')), ['broken-anchor']);
});
