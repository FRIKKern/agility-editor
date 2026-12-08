import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMailHtml, validateMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';

const title = { id: 'headline', type: 'card', sourceType: 'heading', content: { level: 1, heading: 'Updates' } };
const figure = {
  id: 'cover', type: 'card', sourceType: 'figure',
  content: { child: { src: '/media/cover.png', alt: 'An open book' }, caption: 'This month' },
};
const action = { id: 'next', type: 'button', sourceType: 'action', content: { href: '/next', label: 'Read more' } };
const text = { id: 'details', type: 'callout', sourceType: 'paragraph', content: { text: 'Coming soon' } };
const valid = { ok: true, findings: [] };

/** @param {string} html @param {string} code */
function reject(html, code) {
  const report = validateMailHtml(html);
  assert.equal(report.ok, false);
  assert.equal(report.findings[0].code, code);
}

test('preserves reading order and heading levels in one responsive presentation table', () => {
  const subhead = { ...title, id: 'subhead', content: { level: 3, heading: 'Schedule' } };
  const nodes = [title, subhead, text, figure, action];
  const snapshot = structuredClone(nodes);
  const html = renderMailHtml(nodes);
  assert.match(html, /^<table role="presentation" width="100%" [^>]+max-width: 600px;"><tbody>/);
  assert.match(html, /<\/tbody><\/table>$/);
  assert.equal([...html.matchAll(/<table\b/g)].length, 1);
  const rows = [...html.matchAll(/<tr><td data-block-id="([^"]+)">(.+?)<\/td><\/tr>/g)];
  assert.deepEqual(rows.map((row) => row[1]), ['headline', 'subhead', 'details', 'cover', 'next']);
  assert.equal(rows[0][2], '<h1>Updates</h1>');
  assert.equal(rows[1][2], '<h3>Schedule</h3>');
  assert.equal(rows[2][2], '<p>Coming soon</p>');
  assert.match(rows[3][2], /^<img src="\/media\/cover\.png" alt="An open book" style="[^"]+"><p>This month<\/p>$/);
  assert.equal(rows[4][2], '<a href="/next">Read more</a>');
  assert.equal([...html.matchAll(/<td\b/g)].length, nodes.length);
  assert.deepEqual(validateMailHtml(html), valid);
  assert.deepEqual(nodes, snapshot);
  assert.equal(renderMailHtml(nodes), html);
});

test('escapes all five characters in text, ids, alt text, and URL attributes', () => {
  const payload = '<script>"One" & \'Two\'</script><iframe></iframe>';
  const escaped = '&lt;script&gt;&quot;One&quot; &amp; &#39;Two&#39;&lt;/script&gt;&lt;iframe&gt;&lt;/iframe&gt;';
  const id = 'id"><img onerror=\'x\'>&';
  const href = 'https://example.invalid/?a="\'<>&b=2';
  const html = renderMailHtml([
    { ...title, id, content: { ...title.content, heading: payload } },
    { ...figure, content: { src: '/cover.png', alt: payload, caption: '&lt;' } },
    { ...action, content: { href, label: payload } },
  ], { expectedSpec: { entries: [{ id, boundFieldRefs: [] }, { id: 'cover', boundFieldRefs: [] },
    { id: 'next', boundFieldRefs: [] }] } });
  assert.ok(html.includes('data-block-id="id&quot;&gt;&lt;img onerror=&#39;x&#39;&gt;&amp;"'));
  assert.ok(html.includes(`alt="${escaped}"`));
  assert.ok(html.includes('href="https://example.invalid/?a=&quot;&#39;&lt;&gt;&amp;b=2"'));
  assert.equal(html.split(escaped).length - 1, 3);
  assert.ok(html.includes('<p>&amp;lt;</p>'));
  assert.doesNotMatch(html, /<(?:script|iframe)\b/i);
  assert.deepEqual(validateMailHtml(html), valid);
});

test('rejects unsafe link and image URL schemes before returning HTML', () => {
  for (const url of ['javascript:alert(1)', 'VbScRiPt:run', 'data:text/html,hello',
    'data:image/svg+xml,hello', ' JAVASCRIPT:run', 'java\tscript:run', 'java\r\nscript:run',
    '\u0000javascript:run', 'file:///etc/example', 'https:\\example.invalid']) {
    assert.throws(() => renderMailHtml([{ ...action, content: { href: url, label: 'Go' } }]));
    assert.throws(() => renderMailHtml([{ ...figure, content: { src: url, alt: 'Cover' } }]));
  }
  for (const href of ['https://example.invalid/', 'http://example.invalid/', 'mailto:news@example.invalid',
    'tel:+1234', '/next', 'guide.html#start']) {
    assert.deepEqual(validateMailHtml(renderMailHtml([{ ...action, content: { href, label: 'Go' } }])), valid);
  }
});

test('serializes explicit block anchors and resolves links to later rows', () => {
  for (const { anchor, slug } of [{ anchor: 'chapter', slug: 'chapter' },
    { anchor: { slug: 'notes&maps' }, slug: 'notes&maps' }]) {
    const blocks = [
      { id: 'jump', type: 'action', href: '#' + encodeURIComponent(slug), label: 'Read more' },
      { id: 'intro', type: 'heading', heading: 'Intro', anchor },
    ];
    const { chunks, ledger } = transformWebToMail({ id: 'story', type: 'section', blocks });
    const html = renderMailHtml(chunks.flatMap(({ nodes }) => nodes), { expectedSpec: ledger });
    assert.ok(html.includes(`id="${slug.replace('&', '&amp;')}"`));
    assert.deepEqual(validateMailHtml(html, ledger), valid);
  }
});

test('resolves ids and named anchors', () => {
  const html = renderMailHtml([{ ...title, id: 'intro' }, action]).replace('/next', '#chapter');
  const cell = 'data-block-id="intro"';
  for (const target of [
    html.replace('<h1>', '<h1 id="chapter">'),
    html.replace(cell, '$& id="chapter"'),
    html.replace('<h1>', '<a name="chapter"></a><h1>'),
  ]) assert.deepEqual(validateMailHtml(target), valid);
  reject(html.replace(cell, '$& name="chapter"'), 'broken-anchor');
});

test('reports missing fragments even with matching row metadata', () => {
  const html = renderMailHtml([title, action]);
  assert.match(html, /<td data-block-id="headline">/);
  const finding = { code: 'broken-anchor', path: 'rows[1]', message: 'This link has no anchor target' };
  assert.deepEqual(validateMailHtml(html.replace('/next', '#headline')), { ok: false, findings: [finding] });
  const link = { href: '#missing', label: 'Read more' };
  for (const content of [{ action: link }, { slots: { action: link } }]) {
    const hero = { id: 'hero', type: 'card', sourceType: 'hero', content };
    assert.throws(() => renderMailHtml([hero]), { code: 'broken-anchor', findings: [{ ...finding, path: 'rows[0]' }] });
  }
  const jump = { ...action, content: { ...action.content, href: '#headline' } };
  assert.throws(() => renderMailHtml([title, jump, { ...jump, id: 'again' }]), {
    code: 'broken-anchor', findings: [finding, { ...finding, path: 'rows[2]' }],
  });
});

test('the validator rejects active markup, unexpected attributes, and encoded unsafe URLs in edited HTML', () => {
  const html = renderMailHtml([title, figure, action]);
  for (const extra of ['<script>run</script>', '<IFRAME src="/elsewhere"></IFRAME>',
    '<img src="/other.png" alt="Cover" onerror="run">', '<svg onload="run"></svg>',
    '<p id="chapter" onclick="run">Hidden</p>',
    '<!-- <iframe></iframe> -->', '<p style="display:none">Hidden</p>']) {
    reject(html.replace('</td>', extra + '</td>'), 'mail-markup');
  }
  for (const extra of [' onclick="run"', ' ONFOCUS="run"', ' onerror=run', '/onload=run',
    ' srcset="/other.png"', ' href="javascript:run"']) {
    reject(html.replace('href="/next"', 'href="/next"' + extra), 'mail-markup');
  }
  for (const url of ['javascript:run', 'VBScript:run', 'data:text/html,hello', 'java&#13;script:run']) {
    reject(html.replace('/next', url), 'mail-url');
    reject(html.replace('/media/cover.png', url), 'mail-url');
  }
  for (const url of ['jav&#x61;script:run', 'javascript&colon;run', 'java&Tab;script:run', 'java&#9script:run']) {
    reject(html.replace('/next', url), 'mail-markup');
  }
});

test('missing or blank heading and figure text fails closed in renderer and validator', () => {
  for (const empty of [undefined, '', ' \t\u00a0\u200b']) {
    assert.throws(() => renderMailHtml([{ ...title, content: { heading: empty } }]), { code: 'mail-heading' });
    assert.throws(() => renderMailHtml([{ ...figure, content: { src: '/cover.png', alt: empty } }]),
      { code: 'mail-alt' });
  }
  assert.throws(() => renderMailHtml([{ ...title, content: { ...title.content, level: 7 } }]),
    { code: 'mail-heading' });
  const html = renderMailHtml([title, figure]);
  reject(html.replace('>Updates<', '> &#13;\u00a0<'), 'mail-heading');
  reject(html.replace('alt="An open book"', 'alt=""'), 'mail-alt');
  reject(html.replace(' alt="An open book"', ''), 'mail-markup');
  const fallback = renderMailHtml([{ ...figure, content: {}, fallback: { kind: 'alt-text', alt: 'An open book' } }]);
  assert.match(fallback, /<p>An open book<\/p>/);
});

test('preserves Document Field references on their blocks, including unresolved fields', () => {
  const boundTitle = {
    ...title, content: { ...title.content, binding: { field: 'story.title' } },
    intent: { boundFieldRefs: ['story.title', 'story.subtitle'] },
    boundFields: [
      { field: { name: 'story.title' }, placeholder: false, value: 'Live & current' },
      { field: { name: 'story.subtitle' }, placeholder: true },
    ],
  };
  const boundText = {
    ...text, content: { ...text.content, binding: { field: 'story.title', fallback: 'Draft' } },
  };
  const ledger = { entries: [
    { id: title.id, boundFieldRefs: ['story.subtitle', 'story.title'] },
    { id: text.id, boundFieldRefs: ['story.title'] },
  ] };
  const html = renderMailHtml([boundTitle, boundText], { expectedSpec: ledger });
  const titleRef = '<span data-field-ref="story.title"></span>';
  const subtitleRef = '<span data-field-ref="story.subtitle"></span>';
  assert.ok(html.includes('data-block-id="headline">' + titleRef + subtitleRef + '<h1>Live &amp; current</h1>'));
  assert.ok(html.includes('data-block-id="details">' + titleRef + '<p>Draft</p>'));
  assert.deepEqual(validateMailHtml(html, ledger), valid);
  const mutations = [
    html.replace(subtitleRef, ''),
    html.replace(subtitleRef, '').replace('<p>Draft', subtitleRef + '<p>Draft'),
    html.replace(subtitleRef, '&lt;span data-field-ref=&quot;story.subtitle&quot;&gt;'),
    html.replace(subtitleRef, titleRef + subtitleRef),
    html.replace(subtitleRef, subtitleRef.replace('story.subtitle', 'story.body')),
  ];
  for (const changed of mutations) assert.equal(validateMailHtml(changed, ledger).ok, false);
  assert.equal(validateMailHtml(renderMailHtml([boundTitle]), ledger).ok, false);
  assert.throws(() => renderMailHtml([title, boundText], { expectedSpec: ledger }), { code: 'mail-field-ref' });
  const cleared = { ...boundTitle, boundFields: [{ ...boundTitle.boundFields[0], value: '' }] };
  assert.throws(() => renderMailHtml([cleared]), { code: 'mail-heading' });
});

test('uses live media and link bindings with the same safety checks as authored content', () => {
  const boundFigure = {
    ...figure, content: { child: { ...figure.content.child, binding: { field: 'cover.image' } } },
    boundFields: [{ field: { name: 'cover.image' }, placeholder: false, value: { src: '/live.png', alt: 'Live' } }],
  };
  const boundAction = {
    ...action, content: { ...action.content, binding: { field: 'story.href' } },
    boundFields: [{ field: { name: 'story.href' }, placeholder: false, value: 'javascript:run' }],
  };
  const html = renderMailHtml([boundFigure]);
  assert.ok(html.includes('data-field-ref="cover.image"'));
  assert.ok(html.includes('src="/live.png" alt="Live"'));
  assert.throws(() => renderMailHtml([boundAction]), { code: 'mail-url' });
});

test('rejects empty, malformed, and multi-column tables and mismatched ledger order', () => {
  const html = renderMailHtml([title, text]);
  for (const changed of ['', html.replace(/<tr>.*<\/tr>/, ''), html.replace('</td>', '</td><td>Other</td>'),
    html.replace('<td ', '<td colspan="2" '), html.replace('600px', '800px'),
    html.replace('role="presentation"', 'role="table"'), html.replace('</h1>', '</h2>'), html + '<p>More</p>']) {
    reject(changed, 'mail-markup');
  }
  assert.throws(() => renderMailHtml([]), { code: 'mail-empty' });
  assert.throws(() => renderMailHtml([title, title]), { code: 'mail-block-id' });
  const ledger = { entries: [{ id: text.id, boundFieldRefs: [] }, { id: title.id, boundFieldRefs: [] }] };
  assert.equal(validateMailHtml(html, ledger).findings[0].code, 'mail-block-id');
  assert.equal(validateMailHtml(html, { entries: [] }).findings[0].code, 'mail-spec');
});
