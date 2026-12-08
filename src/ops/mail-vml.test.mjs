import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditVmlFallback, buildMsoButton, wrapMsoContainer } from './mail-vml.js';

const start = '<!--[if mso]>';
const end = '<![endif]-->';
const reveal = '<!--[if !mso]><!-->';
const button = { href: 'https://example.test/start', label: 'Get started' };
const image = 'https://example.test/hero.png?q=1&v=2';
const options = { fillColor: ['#', '254365'].join(''), textColor: ['#', 'faf6eb'].join('') };
const audit = (html) => auditVmlFallback(html).findings.map(({ code }) => code);
const branches = (html) =>
  html.match(/^<!--\[if mso\]>(.*)<!\[endif\]--><!--\[if !mso\]><!-->(.*)<!--<!\[endif\]-->$/s);

test('a deterministic button has a linked Word shape and a visible anchor with matching dimensions', () => {
  const args = Object.freeze({ ...button, ...options, width: 180, height: 40, radius: 8 });
  const html = buildMsoButton(args);
  assert.equal(html, buildMsoButton(args));
  const [, mso, fallback] = branches(html);
  assert.match(mso, /^<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="[^"]+"/);
  assert.match(mso, /href="https:\/\/example\.test\/start" style="width:180px;height:40px;v-text-anchor:middle;"/);
  assert.match(mso, /arcsize="40%" .*stroked="f"><w:anchorlock\/><center.*>Get started<\/center><\/v:roundrect>$/);
  assert.ok(mso.includes(`fillcolor="${options.fillColor}"`));
  assert.match(fallback, /^<a href="https:\/\/example\.test\/start".*width:180px;height:40px;.*border-radius:8px;/);
  assert.ok(fallback.includes(`background-color:${options.fillColor};border:0;color:${options.textColor};`));
  assert.match(fallback, />Get started<\/a>$/);
  assert.deepEqual(audit(html), []);
  assert.match(buildMsoButton({ ...button, width: 10, height: 8 }), /arcsize="100%"/);
});

test('cards, generic containers and heroes have VML textboxes and responsive HTML tables', () => {
  for (const kind of /** @type {const} */ (['card', 'container', 'hero'])) {
    const html = wrapMsoContainer('Main content', { kind, heading: 'Welcome', width: 540, ...options });
    const [, mso, fallback] = branches(html);
    assert.match(mso, /^<v:rect .*style="width:540px;/);
    assert.match(mso, /<v:textbox inset="0,0,0,0"[^>]*>.*<\/v:textbox><\/v:rect>$/);
    assert.match(fallback, /^<table role="presentation" width="100%".*max-width:540px;/);
    const content = kind === 'hero' ? '<h1>Welcome</h1>' : '<h2>Welcome</h2>';
    for (const branch of [mso, fallback]) {
      assert.ok(branch.includes(content + '<p>Main content</p>'));
      assert.equal(branch.includes('height:280px;'), kind === 'hero');
    }
    assert.equal(mso.includes('mso-fit-shape-to-text:true;'), kind !== 'hero');
    assert.deepEqual(audit(html), []);
  }
});

test('a hero supplies equivalent escaped background URLs and a resolved fill', () => {
  const html = wrapMsoContainer('Lead', { kind: 'hero', backgroundUrl: image, height: 300, ...options });
  const [, mso, fallback] = branches(html);
  const url = 'https://example.test/hero.png?q=1&amp;v=2';
  assert.ok(mso.includes(`<v:fill type="frame" aspect="atleast" src="${url}"/>`));
  assert.ok(mso.includes(`fillcolor="${options.fillColor}"`));
  assert.match(mso, /height:300px/);
  assert.ok(fallback.includes(`background="${url}"`));
  assert.ok(fallback.includes(`height:300px;background-color:${options.fillColor};`));
  assert.deepEqual(audit(html), []);
  assert.equal(html, wrapMsoContainer('Lead', { ...options, height: 300, backgroundUrl: image, kind: 'hero' }));
});

test('all APIs normalize mail and email to the same result', () => {
  const html = buildMsoButton({ ...button, surface: 'email' }) + wrapMsoContainer('Body', { surface: 'email' });
  assert.equal(html, buildMsoButton({ ...button, surface: 'mail' }) + wrapMsoContainer('Body', { surface: 'mail' }));
  const expected = { ok: true, surface: 'email', findings: [] };
  assert.deepEqual(auditVmlFallback(html, { surface: 'email' }), expected);
  assert.deepEqual(auditVmlFallback(html, { surface: 'mail' }), expected);
  assert.throws(() => buildMsoButton({ ...button, surface: /** @type {any} */ ('web') }), RangeError);
  assert.throws(() => wrapMsoContainer('Body', { surface: /** @type {any} */ ('tui') }), RangeError);
  assert.throws(() => auditVmlFallback(html, { surface: /** @type {any} */ ('unknown') }), RangeError);
});

test('generation escapes content, attributes and comment delimiters in both branches', () => {
  const payload = '<![endif]--> --!> ]> --- "<a>" & \'🐕\'';
  const escaped = '&lt;![endif]&#45;-&gt; &#45;-!&gt; ]&gt; &#45;&#45;- &quot;&lt;a&gt;&quot; &amp; &apos;🐕&apos;';
  const href = 'https://example.test/?k="]>--!><"\'&m=1';
  const url = 'https://example.test/?k=&quot;]&gt;&#45;-!&gt;&lt;&quot;&apos;&amp;m=1';
  const html = buildMsoButton({ href, label: payload });
  for (const part of branches(html).slice(1)) {
    assert.ok(part.includes(`href="${url}"`));
    assert.ok(part.includes(escaped));
    assert.doesNotMatch(part, /--|\]>/);
  }
  const container = wrapMsoContainer(payload, { heading: payload, backgroundUrl: href });
  for (const part of branches(container).slice(1)) assert.equal(part.split(escaped).length, 3);
  assert.deepEqual(audit(html + container), []);
  for (const invalid of ['\0', '\ud800', '\uffff']) {
    assert.throws(() => buildMsoButton({ ...button, label: invalid }), TypeError);
    assert.throws(() => wrapMsoContainer(invalid), TypeError);
  }
});

test('generation permits absolute HTTP and HTTPS and mailto links, and rejects unsafe or ambiguous URLs', () => {
  for (const href of ['HTTP://example.test', 'https://example.test/a', 'mailto:help@example.test?subject=Hello']) {
    assert.deepEqual(audit(buildMsoButton({ ...button, href })), []);
  }
  for (const url of ['javascript:alert(1)', 'JaVaScRiPt:foo', 'java\nscript:x', 'data:text/html,a', 'vbscript:x',
    'ftp://example.test', 'tel:123', '//example.test', '/relative', ' https://example.test', 'https://', 'http:x',
    'https:///example.test', 'https:\\example.test', 'javascript&#58;x', '']) {
    assert.throws(() => buildMsoButton({ ...button, href: url }), /Unsafe email URL/);
    assert.throws(() => wrapMsoContainer('Hero', { backgroundUrl: url }), /Unsafe email URL/);
  }
  assert.throws(() => wrapMsoContainer('Hero', { backgroundUrl: 'mailto:help@example.test' }), /Unsafe email URL/);
});

test('generation refuses invalid CSS dimensions, swatches and blank content', () => {
  for (const extra of [{ width: '20;display:none' }, { height: 0 }, { radius: 30 }, { width: Infinity },
    { fillColor: '" onload="code' }, { textColor: 'var(--bark-ink)' }]) {
    assert.throws(() => buildMsoButton({ ...button, .../** @type {any} */ (extra) }));
  }
  assert.throws(() => wrapMsoContainer('Body', { height: -10 }), RangeError);
  assert.throws(() => wrapMsoContainer('', { heading: ' ' }), TypeError);
  assert.throws(() => buildMsoButton({ ...button, label: ' ' }), TypeError);
});

test('audit accepts common case variants, quoted XML and split Outlook backgrounds', () => {
  const variant = buildMsoButton(button).replace('[if mso]', '[IF GTE MSO 9]')
    .replace("[if !mso]><!-->", "[if !MSO]><!-- -->").replace('href="https://example.test/start"',
      "HREF='https://example.test/start'").replaceAll('v:roundrect', 'V:ROUNDRECT');
  const background = start + '<v:rect><v:textbox>' + end + '<div>Visible content</div>' +
    start + '</v:textbox></v:rect>' + end;
  assert.deepEqual(audit(variant + background), []);
  const mismatch = background.replace(start + '</v:textbox>', '<!--[if gte mso 9]></v:textbox>');
  assert.ok(audit(mismatch).includes('vml-markup'));
});

test('audit detects broken, stray, nested and prematurely closed MSO conditionals', () => {
  const html = buildMsoButton(button);
  for (const bad of [html.replace(end, ''), html.replace(end, '<![endif]--!>'), end + html,
    html.replace(reveal, '<!--[if !mso]>'), html.replace('<!--' + end, end),
    html.replace(start, start + start), html.replace('>Get started</center>', '>--!>Get started</center>'),
    html.replace('>Get started</center>', '>]>Get started</center>')]) {
    assert.ok(audit(bad).includes('mso-conditional'), bad);
  }
  assert.ok(audit(html.replace('</v:roundrect>', '</v:rect>')).includes('vml-markup'));
  assert.ok(audit(html.replace('href="https://', 'href="--!>https://')).includes('mso-conditional'));
});

test('audit reports unescaped and malformed VML attributes with a source offset', () => {
  const html = buildMsoButton(button);
  for (const replacement of ['href=https://example.test/start', 'href="https://example.test/?a=1&b=2"',
    'href="https://example.test/<x"', 'href="https://example.test/&nbsp;"', 'href="https://example.test/&#0;"',
    'href="https://example.test/" onclick="run()"', 'href="https://example.test/" HREF="https://example.test/"',
    'href="https://example.test/" bad@key="x"']) {
    const bad = html.replace(`href="${button.href}"`, replacement);
    const result = auditVmlFallback(bad);
    assert.ok(!result.ok, replacement);
    assert.ok(result.findings.some(({ code, path }) => code === 'vml-attributes' && path === `html[${start.length}]`));
  }
});

test('audit finds unsafe URLs in VML, visible HTML, and CSS backgrounds', () => {
  const html = buildMsoButton(button);
  for (const url of ['javascript:run()', 'jav&#x61;script&#58;run()', '&#9;vbscript:run()', '//example.test',
    'data:text/html,x', '/relative']) {
    assert.ok(audit(html.replace(button.href, url)).includes('vml-url'), url);
    assert.ok(audit(html.replace(`<a href="${button.href}`, `<a href="${url}`)).includes('vml-url'), url);
  }
  assert.ok(audit(html.replace(`<a href="${button.href}`, '<a href="javascript&colon;run()')).includes('vml-url'));
  const hero = wrapMsoContainer('Main', { backgroundUrl: image });
  const style = 'style';
  for (const bad of [hero.replace('src="https:', 'src="data:'), hero.replace('background="https:', 'background="file:'),
    hero + '<img src=vbscript:go />', hero + '<p style="background-image:url(&quot;data:text/html,a&quot;)">x</p>',
    `<${style}>.hero { background-image: url(ftp://example.test/a) }</${style}>` + hero]) {
    assert.ok(audit(bad).includes('vml-url'), bad);
  }
});

test('audit requires genuine paired fallback markup for each component', () => {
  const html = buildMsoButton(button);
  const hero = wrapMsoContainer('Body', { kind: 'hero' });
  for (const bad of [undefined, '', '<a href="https://example.test/start">Only HTML</a>',
    html.split(reveal)[0], html.replace('Get started</a>', '</a>'), html.replace('<a href=', '<a title='),
    html.replace(`<a href="${button.href}`, '<a href="https://example.test/another'),
    `<textarea>${html}</textarea>`, `<p data-example="${html.replaceAll('"', '&quot;')}">Example</p>`,
    html.split(reveal)[0] + html, '<div>' + hero.split(reveal)[0] + '</div>', hero.split(reveal)[0] + hero]) {
    assert.ok(audit(bad).includes('vml-fallback'), bad);
  }
});
