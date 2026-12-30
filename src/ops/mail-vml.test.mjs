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
