import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMailPlainText } from '../../src/ops/mail-envelope.js';
import { renderMailHtml } from '../../src/ops/mail-render.js';
import { verifyMailParity } from './mail-parity.mjs';

const href = '/reserve?day=1&seat=2';
const subject = 'Workshop & studio';
const preview = 'Bring a notebook';
const title = '<title>Workshop &amp; studio</title>';
const preheader = '<div data-preheader style="display:none">Bring a notebook</div>';
const rows = [
  '<tr><td><h1>Session details</h1></td></tr>',
  '<tr><td><p>Meet at the <strong>main entrance</strong>.</p></td></tr>',
  '<tr><td><img src="/entrance" alt="Courtyard &#38; ramp"><p>Step-free access</p></td></tr>',
  '<tr><td><a href="/reserve?day=1&amp;seat=2">Reserve a seat</a></td></tr>',
  '<tr><td><p>0</p></td></tr>',
  '<tr><td><p>false</p></td></tr>',
];

function fixture(surface = 'email') {
  return {
    source: {
      title: subject, preheader: preview,
      fields: { workshop: { href, photo: { src: '/entrance', alt: 'Courtyard & ramp' }, seats: 0, open: false } },
      blocks: [
        { id: 'heading', type: 'heading', text: 'Session details' },
        { id: 'body', type: 'paragraph', content: [{ text: 'Meet at the ' }, { text: 'main entrance.' }] },
        { id: 'photo', type: 'figure', alt: 'Draft alt', caption: 'Step-free access',
          binding: { field: 'workshop.photo' } },
        { id: 'link', type: 'button', label: 'Reserve a seat', href: '/draft', binding: { field: 'workshop.href' } },
        { id: 'count', type: 'field-bound', binding: { field: 'workshop.seats', fallback: 'Unknown' } },
        { id: 'state', type: 'field-bound', binding: { field: 'workshop.open' } },
      ],
    },
    projection: {
      surface,
      html: `<!doctype html><html><head>${title}</head><body>${preheader}
        <span aria-hidden="true" style="display:none">&zwnj;&nbsp;</span>
        <table width="100%" style="width:100%;max-width:600px"><tbody>${rows.join('')}</tbody></table>
        </body></html>`,
      plainText: [subject, preview, 'Session details', 'Meet at the main entrance.', 'Courtyard & ramp',
        'Step-free access', `Reserve a seat (${href})`, '0', 'false'].join('\n\n'),
    },
  };
}

function fails(evidence, code) {
  const verdict = verifyMailParity(evidence);
  assert.equal(verdict.status, 'fail');
  assert.ok(verdict.failures.some((failure) => failure.code === code), JSON.stringify(verdict.failures));
  return verdict;
}

test('mail and email yield a frozen pass', () => {
  for (const surface of ['email', 'mail']) {
    const verdict = verifyMailParity(fixture(surface));
    assert.deepEqual(verdict, { surface: 'email', status: 'pass', failures: [] });
    assert.ok(Object.isFrozen(verdict) && Object.isFrozen(verdict.failures));
  }
});

test('accepts rendered sections and field fallback', () => {
  const blocks = [
    { id: 'intro', type: 'heading', text: 'Agenda' },
    { id: 'notice', type: 'text', binding: { field: 'schedule', fallback: 'Details soon' } },
    { id: 'image', type: 'image', src: '/room', alt: 'Study room' },
    { id: 'cta', type: 'action', label: '/join', href: '/join' },
  ];
  const source = { sections: [{ blocks: blocks.slice(0, 2) }, { blocks: blocks.slice(2) }] };
  const html = renderMailHtml(blocks.map(({ id, type, ...content }) => ({ id, type, content })));
  const plainText = renderMailPlainText(source);
  assert.equal(plainText, 'Agenda\n\nDetails soon\n\nStudy room\n\n/join');
  assert.deepEqual(verifyMailParity({ source, projection: { surface: 'mail', html, plainText } }).failures, []);
});

test('keeps card slots and rich fields in order', () => {
  const source = {
    fields: { story: { blocks: [{ text: 'Keep ' }, { text: 'reading' }] } },
    blocks: [
      { type: 'cards', items: [{ slots: {
        title: 'Studio session', body: 'Open doors', media: { alt: 'Workshop bench' },
        action: { label: 'Details', href: '#info' },
      } }] },
      { type: 'rich-text', text: 'Draft story', binding: { field: 'story' } },
    ],
  };
  const html = '<h2>Studio session</h2><p>Open doors</p><p>Workshop bench</p><a href="#info">Details</a>'
    + '<p>Keep</p><p>reading</p>';
  const plainText = 'Studio session\nOpen doors\nWorkshop bench\nDetails (#info)\nKeep\nreading';
  assert.equal(verifyMailParity({ source, projection: { surface: 'email', html, plainText } }).status, 'pass');
});

test('rejects shared omissions, edits and reordering', () => {
  for (const [from, to] of [['Session details', 'Details'], ['main entrance', 'side room'], ['>0<', '>1<'],
    ['>false<', '>true<'], ['Step-free access', ''], [rows[0] + rows[1], rows[1] + rows[0]]]) {
    const input = fixture();
    input.projection.html = input.projection.html.replace(from, to);
    fails(input, 'mail-reading-order');
  }
  const input = fixture();
  input.projection.html = input.projection.html.replace(rows[0] + rows[1], rows[1] + rows[0]);
  input.projection.plainText = input.projection.plainText.replace('Session details\n\nMeet at the main entrance.',
    'Meet at the main entrance.\n\nSession details');
  fails(input, 'mail-reading-order');
  fails(input, 'mail-plain-text');
});

test('requires native CTA and alt evidence', () => {
  for (const [from, to, code] of [
    [rows[3], `<tr><td>Reserve a seat (${href})</td></tr>`, 'mail-cta'],
    ['Reserve a seat</a>', 'Reserve now</a>', 'mail-cta'],
    ['/reserve?day=1&amp;seat=2', '/draft', 'mail-cta'],
    ['<img src="/entrance" alt="Courtyard &#38; ramp">', '<span>Courtyard &amp; ramp </span>', 'mail-alt'],
    [' alt="Courtyard &#38; ramp"', '', 'mail-alt'],
    ['alt="Courtyard &#38; ramp"', 'alt="Other entrance"', 'mail-alt'],
    ['src="/entrance"', 'src="/different-photo"', 'mail-alt'],
  ]) {
    const input = fixture();
    input.projection.html = input.projection.html.replace(from, to);
    fails(input, code);
  }
});

test('requires inbox copy and plain-text content', () => {
  for (const [part, code] of [[title, 'mail-title'], [preheader, 'mail-preheader']]) {
    const input = fixture();
    input.projection.html = input.projection.html.replace(part, '');
    fails(input, code);
  }
  for (const copy of [subject, preview, href, 'Courtyard & ramp', 'Session details', '\n\n0\n\n']) {
    const input = fixture();
    input.projection.plainText = input.projection.plainText.replace(copy, '');
    fails(input, 'mail-plain-text');
  }
  const input = fixture();
  input.projection.html = input.projection.html.replace('Session details', '<span hidden>Session details</span>');
  fails(input, 'mail-reading-order');
});

test('flags unsafe elements, events and encoded URLs', () => {
  for (const [markup, code] of [
    ['<SCRIPT>inert</SCRIPT>', 'mail-element'],
    ['<form></form>', 'mail-element'],
    ['<iframe src="/embedded"></iframe>', 'mail-element'],
    ['<link HREF="/theme.css" rel="alternate stylesheet">', 'mail-element'],
    ['<span OnClick = "inert"></span>', 'mail-event'],
    ['<span onfocus></span>', 'mail-event'],
    ['<a href=JaVaScRiPt:inert>x</a>', 'mail-url'],
    ['<a href="data:text/plain,inert">x</a>', 'mail-url'],
    ['<a href="java&#x09;script&colon;inert">x</a>', 'mail-url'],
    ['<a href="jav&#97script&#58inert">x</a>', 'mail-url'],
    ['<a href="java&NewLine;script&colon;inert">x</a>', 'mail-url'],
    ['<!--[if mso]><form></form><![endif]-->', 'mail-element'],
  ]) {
    const input = fixture();
    input.projection.html = input.projection.html.replace('</body>', `${markup}</body>`);
    fails(input, code);
  }
});

test('accepts comments and escaped text', () => {
  const input = fixture();
  input.source.blocks.push({ id: 'escape', type: 'text', text: '<script> and onload="copy"' });
  input.projection.plainText += '\n<script> and onload="copy"';
  input.projection.html = input.projection.html.replace('</body>',
    '<!-- <script>ignored</script> --><p>&lt;script&gt; and onload=&quot;copy&quot;</p></body>');
  assert.equal(verifyMailParity(input).status, 'pass');
});

test('checks width declarations against 600 px', () => {
  for (const html of [
    '<p style="WIDTH : 600.01px!important"></p>',
    '<table width="601"><tr><td></td></tr></table>',
    '<div style="max-width:601px"></div>',
    '<div style="min-width:601px;max-width:600px"></div>',
    '<div style="width:700px;max-width:600px;max-width:none"></div>',
    '<style>@media screen { .outer { width: 700px; } }</style>',
    '<!--[if mso]><table width="601"><![endif]-->',
  ]) {
    const input = fixture();
    input.projection.html = input.projection.html.replace('</body>', `${html}</body>`);
    fails(input, 'mail-width');
  }
  const input = fixture();
  input.projection.html = input.projection.html.replace('</body>',
    '<div style="max-width:600px;width:750px"></div><div style="width:100%;max-width:600px"></div></body>');
  assert.equal(verifyMailParity(input).status, 'pass');
});

test('freezes failures for invalid evidence', () => {
  const input = fixture('web');
  const first = fails(input, 'mail-surface');
  assert.deepEqual(verifyMailParity(input), first);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.failures) && Object.isFrozen(first.failures[0]));
  fails({}, 'invalid-source');
  fails({ source: { blocks: {} }, projection: {} }, 'invalid-source');
  fails({ ...fixture(), source: { blocks: [] } }, 'invalid-source');
  input.projection.surface = 'email';
  input.projection.html += '<div';
  fails(input, 'mail-markup');
  input.projection.html = '';
  fails(input, 'missing-html');
  input.projection.plainText = '';
  fails(input, 'mail-plain-text');
});

test('rejects own getters without calling them', () => {
  for (const select of [
    (input) => [input, 'source'],
    (input) => [input.projection, 'html'],
    (input) => [input.source.blocks, '0'],
    (input) => [input.source.blocks[2].binding, 'field'],
    (input) => [input.source.fields.workshop, 'photo'],
  ]) {
    let calls = 0;
    const input = fixture();
    const [target, key] = select(input);
    Object.defineProperty(target, key, { get() { calls++; } });
    fails(input, 'invalid-evidence');
    assert.equal(calls, 0);
  }
});

test('rejects custom prototypes and proxies', () => {
  let calls = 0;
  const proto = { get href() { calls++; return href; }, get 0() { calls++; return rows[0]; } };
  const input = fixture();
  Object.setPrototypeOf(input.source.fields.workshop, proto);
  fails(input, 'invalid-evidence');
  const array = fixture();
  delete array.source.blocks[0];
  Object.setPrototypeOf(array.source.blocks, proto);
  fails(array, 'invalid-evidence');
  const proxy = new Proxy({}, { getPrototypeOf() { calls++; return null; } });
  fails({ ...fixture(), source: proxy }, 'invalid-evidence');
  assert.equal(calls, 0);
});

test('accepts null prototypes and ignores inherited fields', () => {
  const input = fixture();
  input.source = Object.assign(Object.create(null), input.source);
  input.projection = Object.assign(Object.create(null), input.projection);
  input.source.blocks[0] = Object.assign(Object.create(null), input.source.blocks[0]);
  assert.equal(verifyMailParity(input).status, 'pass');

  let calls = 0;
  input.source.blocks[0].binding = { field: 'inheritedMailValue' };
  Object.defineProperty(Object.prototype, 'inheritedMailValue', { configurable: true, get() { calls++; } });
  try { assert.equal(verifyMailParity(input).status, 'pass'); }
  finally { Reflect.deleteProperty(Object.prototype, 'inheritedMailValue'); }
  assert.equal(calls, 0);
});

test('rejects sparse and circular data without filling gaps', () => {
  const input = fixture();
  delete input.source.blocks[1];
  fails(input, 'invalid-evidence');
  input.source.blocks = [{ id: 'gap', type: 'text', content: Array(9) }];
  fails(input, 'invalid-evidence');
  const cycle = fixture();
  cycle.source.fields.workshop.self = cycle.source.fields;
  fails(cycle, 'invalid-evidence');
});
