import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeMailCompatibility, GMAIL_CLIP_LIMIT_BYTES, MAIL_STACK_WIDTH_PX } from './mail-compat.js';

const meta = '<meta name="color-scheme" content="light dark">';
const ink = ['#', 'f3f3f3'].join('');
const paper = ['#', '242424'].join('');
const tokens = `:root { --bark-ink: ${ink}; --ui-paper: ${paper}; }`;
const paint = 'color: var(--bark-ink); background-color: var(--ui-paper);';
const theme = `@media (prefers-color-scheme: dark) { .letter { ${paint} } }`;
const open = '<!--[if mso]><table width="600" role="presentation"><tr><td><![endif]-->';
const close = '<!--[if mso]></td></tr></table><![endif]-->';
const row = '<tr><td><p>First row</p></td></tr>';
const table = '<table class="letter" role="presentation" width="100%" style="width: 100%; max-width: 600px">' +
  `<tbody>${row}<tr><td><p>Second row</p></td></tr></tbody></table>`;
const styleTag = 'style';
const head = `${meta}<${styleTag}>${tokens}${theme}</${styleTag}>`;
const mail = head + open + table + close;
const codes = (html) => analyzeMailCompatibility(html).findings.map(({ code }) => code);

test('a packaged Tier-1 stack meets all four rules', () => {
  assert.equal(GMAIL_CLIP_LIMIT_BYTES, 102_400);
  assert.equal(MAIL_STACK_WIDTH_PX, 600);
  const bytes = Buffer.byteLength(mail, 'utf8');
  assert.deepEqual(analyzeMailCompatibility(mail), {
    ok: true,
    gmail: { bytes, limitBytes: 102_400, remainingBytes: 102_400 - bytes, clipped: false },
    findings: [],
  });
  const full = `\n<!DOCTYPE HTML><HTML><HEAD>${head}<title>Sample</title></HEAD>` +
    `<BODY>${open}${table}${close}</BODY></HTML>`;
  assert.deepEqual(codes(full), []);
});

test('absent or malformed input yields a finding and preserves available byte counts', () => {
  for (const html of [undefined, null, 1, [], {}, new String(mail)]) {
    assert.deepEqual(analyzeMailCompatibility(html), {
      ok: false, gmail: null,
      findings: [{ client: 'all', code: 'mail-html', path: 'html', message: 'Expected Tier-1 email HTML' }],
    });
  }
  for (const html of ['', ' \t', '<!-- no content -->', '<table>', '<table></div>', mail.replace('</td>', '</tr>'),
    mail.replace('width="100%"', 'width="100%" WIDTH="600"'), '<html><head></head></html>']) {
    const result = analyzeMailCompatibility(html);
    assert.equal(result.ok, false, html);
    assert.equal(result.gmail.bytes, Buffer.byteLength(html));
    assert.deepEqual(codes(html), ['mail-html']);
  }
});

test('Gmail measures the unchanged HTML at, below and above 102,400 bytes', () => {
  const padded = (bytes) => mail + `<!--${'x'.repeat(bytes - Buffer.byteLength(mail) - 7)}-->`;
  for (const delta of [-1, 0, 1]) {
    const html = padded(GMAIL_CLIP_LIMIT_BYTES + delta);
    const result = analyzeMailCompatibility(html);
    assert.equal(result.ok, delta <= 0);
    assert.deepEqual(result.gmail, {
      bytes: GMAIL_CLIP_LIMIT_BYTES + delta, limitBytes: GMAIL_CLIP_LIMIT_BYTES,
      remainingBytes: delta === 0 ? 0 : -delta, clipped: delta > 0,
    });
    assert.deepEqual(result.findings, delta > 0 ? [{
      client: 'gmail', code: 'gmail-clip', path: 'html', message: 'HTML exceeds the Gmail clip budget by 1 UTF-8 bytes',
    }] : []);
  }
});

test('Gmail counts UTF-8 bytes in content, links, and markup', () => {
  const html = mail.replace('First row', '<a href="/résumé?tag=猫&amp;k=a">🐕</a>\r\n\ud800');
  const result = analyzeMailCompatibility(html);
  assert.equal(result.gmail.bytes, Buffer.byteLength(html, 'utf8'));
  assert.ok(result.gmail.bytes > html.length);
  const nearLimit = mail + ' '.repeat(GMAIL_CLIP_LIMIT_BYTES - mail.length - 1);
  assert.equal(analyzeMailCompatibility(nearLimit + 'a').gmail.remainingBytes, 0);
  assert.equal(analyzeMailCompatibility(nearLimit + '🐕').gmail.remainingBytes, -3);
  const malformed = '<' + 'x'.repeat(GMAIL_CLIP_LIMIT_BYTES);
  assert.deepEqual(codes(malformed), ['mail-html', 'gmail-clip']);
});

test('Outlook accepts an MSO-only wrapper with an optional explicit table body', () => {
  const start = "<!--[IF MSO]><TABLE role='presentation' WIDTH=580><TBODY><TR><TD><![ENDIF]-->";
  const end = '<!--[IF MSO]></TD></TR></TBODY></TABLE><![ENDIF]-->';
  assert.deepEqual(codes(head + start + table + end), []);
});

test('Outlook detects missing, non-MSO, misplaced, empty and invalid ghost wrappers', () => {
  const goodBody = open + table + close;
  for (const body of [table, table + close, open + table, table + open + close, close + table + open,
    goodBody.replaceAll('[if mso]', '[if !mso]'), goodBody.replaceAll('[if mso]', '[if gte mso 16]'),
    goodBody.replace('width="600"', 'width="100%"'), goodBody.replace('width="600"', 'width="601"'),
    goodBody.replace('width="600"', 'width="0"'), goodBody.replace('width="600"', 'style="width:600px"'),
    goodBody.replace('<tr><td><![endif]', '<tr><td>extra<![endif]'),
    goodBody.replace('<tr><td><![endif]', '<tr><td colspan="2"><![endif]'),
    goodBody.replace('<tr><td><![endif]', '<tr><td></td><td><![endif]'),
    goodBody.replace('</td></tr></table><![endif]', '</tr></td></table><![endif]'),
    '<!--[if mso]><table width="600"><tr><td></td></tr></table><![endif]-->' + table]) {
    assert.deepEqual(codes(head + body), ['outlook-mso-wrap'], body);
  }
});

test('text, comments and quoted attributes cannot supply structural evidence', () => {
  const mock = `<title>${open}${table}${close}</title>`;
  const title = `<!doctype html><html><head>${head}${mock}</head><body>${table}</body></html>`;
  assert.deepEqual(codes(title), ['outlook-mso-wrap']);
  const attribute = table.replace('<p>', `<p title='${open}${close}'>`);
  assert.deepEqual(codes(head + attribute), ['outlook-mso-wrap']);
  assert.deepEqual(codes(mail.replace('<p>', '<p title=">" data-example="&lt;td&gt;">')), []);
  assert.deepEqual(codes(mail.replace(theme, `/* ${theme} */`)), ['apple-mail-dark-tokens']);
  assert.deepEqual(codes(mail.replace(meta, `<!--${meta}-->`)), ['apple-mail-dark-tokens']);
});

test('Apple Mail accepts paired root token overrides and a case-insensitive screen query', () => {
  const replacement = `.letter { ${paint} } @MEDIA screen and (Prefers-Color-Scheme: DARK) ` +
    `{ :root { --bark-ink: ${paper}; --ui-paper: ${ink}; } }`;
  assert.deepEqual(codes(mail.replace(theme, replacement)), []);
});

test('Apple Mail requires a genuine dark rule with an opt-in and a resolved token pair', () => {
  for (const html of [mail.replace(meta, ''), mail.replace(meta, meta + meta),
    mail.replace('light dark', 'light'), mail.replace('scheme: dark', 'scheme: light'),
    mail.replace('scheme: dark', 'scheme: dark) and (max-width: 600px'),
    mail.replace(paint, 'color: var(--bark-ink);'), mail.replace(paint, 'background: var(--ui-paper);'),
    mail.replace('var(--bark-ink)', ink), mail.replace('var(--ui-paper)', 'var(--external-paper)'),
    mail.replace('var(--ui-paper)', `var(--ui-paper, ${paper})`),
    mail.replaceAll('--ui-paper', '--external-paper'), mail.replace(`--bark-ink: ${ink};`, ''),
    mail.replace(ink, 'initial'), mail.replace(ink, 'var(--ui-paper)'), mail.replace(ink, 'url(/example)'),
    mail.replace(tokens, `@media (max-width: 600px) { ${tokens} }`),
    mail.replace(paint, `color: var(--bark-ink); } .letter { background-color: var(--ui-paper);`),
    mail.replace(theme, `.letter { ${paint} } @media (prefers-color-scheme: dark) { :root { --bark-ink: ${paper}; } }`),
    mail.replace(theme, `.letter { content: "${theme}"; }`)]) {
    assert.deepEqual(codes(html), ['apple-mail-dark-tokens'], html);
  }
});

test('a fluid stack can use a narrower cap, bounded images and a supplementary media rule', () => {
  const responsive = '@media screen and (max-width: 600px) { .image { width: 100% !important; } }';
  const image = '<img class="image" src="/photo.png" alt="Example" width="960"' +
    ' style="display:block; max-width:100%; height:auto" />';
  const html = mail.replace(theme, theme + responsive).replace('max-width: 600px', 'max-width: 540PX')
    .replace('<p>First row</p>', image);
  assert.deepEqual(codes(html), []);
  assert.deepEqual(codes(html.replace('width: 100%; ', '')), []);
  assert.deepEqual(codes(html.replace('width="100%" ', '')), []);
});

test('responsive checks fail closed on restrictive dimensions and nonstacked rows', () => {
  for (const html of [mail.replace('max-width: 600px', 'max-width: 601px'),
    mail.replace('max-width: 600px', 'max-width: 600px; max-width: 100%'),
    mail.replace('max-width: 600px', 'max-width: 100%'), mail.replace('width: 100%', 'width: 600px'),
    mail.replace('width="100%"', 'width="600"'), mail.replace('width="100%" ', '').replace('width: 100%; ', ''),
    mail.replace(row, '<tr></tr>'), mail.replace(row, '<tr><td>A</td><td>B</td></tr>'),
    mail.replace(row, '<tr><td rowspan="2">A</td></tr>'), mail.replace(row, '<tr><td colspan="2">A</td></tr>'),
    mail.replace(row, '<tr><td nowrap>A</td></tr>'),
    mail.replace('<p>', '<p style="width: 640px">'), mail.replace('<p>', '<p style="min-width: 100%">'),
    mail.replace('<p>', '<p style="display: grid">'), mail.replace('<p>', '<p style="white-space: nowrap">'),
    mail.replace('<p>First row</p>', '<img width="600" src="/photo.png" alt="Example">'),
    mail.replace('<p>First row</p>', '<table><tr><td>Nested</td></tr></table>'),
    mail.replace(theme, theme + '.letter { width: 700px; }'),
    mail.replace('width: 100%', 'width: 600px').replace(theme, theme +
      '@media screen and (max-width: 600px) { table { width: 100% !important; } }')]) {
    assert.deepEqual(codes(html), ['mail-safe-stack'], html);
  }
});

test('reports are deterministic and findings accumulate independently', () => {
  const html = '<div>' + '🐕'.repeat(GMAIL_CLIP_LIMIT_BYTES / 4) + '</div>';
  const first = analyzeMailCompatibility(html);
  assert.deepEqual(first.findings.map(({ client, code, path }) => [client, code, path]), [
    ['gmail', 'gmail-clip', 'html'], ['outlook', 'outlook-mso-wrap', 'html.body'],
    ['apple-mail', 'apple-mail-dark-tokens', 'html.head'], ['all', 'mail-safe-stack', 'html.body'],
  ]);
  const second = analyzeMailCompatibility(html);
  assert.deepEqual(second, first);
  first.findings.pop();
  assert.equal(second.findings.length, 4);
});
