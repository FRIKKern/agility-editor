import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../../src/model/m1-page.js';
import { FIT_WORDS } from '../../src/canvas/prose.js';
import { escapeHtml, renderLiveCss, renderLiveHtml, sanitizeHref, sanitizeSrc } from './live-page.mjs';

test('M1 renders a script-free document with one semantic measurement marker per block', () => {
  const section = createM1Page();
  const html = renderLiveHtml(section);
  assert.match(html, /^<!doctype html>\n<html lang="en" data-skin="neutral" data-color-scheme="system">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.doesNotMatch(html, /<script\b/i);
  assert.deepEqual([...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]), [
    '/barkui/tokens.css', '/barkui/css/base.css', '/live.css',
  ]);
  assert.match(html, /<section id="s1" data-section="s1">/);
  assert.deepEqual([...html.matchAll(/<(\w+) data-block="([^"]+)"/g)].map((match) => match.slice(1)), [
    ['h1', 'h1'], ['p', 'p1'], ['img', 'img'], ['a', 'a1'],
  ]);
  assert.match(html, /<h1 data-block="h1" dir="auto">Welcome<\/h1>/);
  assert.match(html, /<p data-block="p1" dir="auto">Start with a shape\./);
  assert.match(html, /<figure><img data-block="img" src="data:image\/png;base64,[^"]+" alt="A triangle centered/);
  assert.match(html, /<figcaption dir="auto">A study in simple shapes\.<\/figcaption><\/figure>/);
  assert.match(html, /<a data-block="a1" dir="auto" href="#s1">Return to the top<\/a>/);
});

test('document text and attributes are escaped and unsafe resource attributes are omitted', () => {
  const section = createM1Page();
  const payload = '"><script>"&\'</script>';
  const escaped = '&quot;&gt;&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;';
  assert.equal(escapeHtml(payload), escaped);
  section.id = payload;
  section.blocks[0].heading = payload;
  section.blocks[1].text = payload;
  section.blocks[2].alt = payload;
  section.blocks[2].caption = payload;
  section.blocks[2].src = 'data:text/html,unsafe';
  section.blocks[3].label = payload;
  section.blocks[3].href = 'java\tscript:unsafe';
  const html = renderLiveHtml(section, { cssHrefs: ['javascript:unsafe', '/live.css?x="&y=2'] });
  assert.doesNotMatch(html, /<script\b|data:text\/html|javascript:/i);
  assert.ok(html.includes(`<title>${escaped}</title>`));
  assert.ok(html.includes(`<section id="${escaped}" data-section="${escaped}">`));
  assert.ok(html.includes(`<h1 data-block="h1" dir="auto">${escaped}</h1>`) && html.includes(`>${escaped}</p>`));
  assert.ok(html.includes(`<img data-block="img" alt="${escaped}">`));
  assert.ok(html.includes(`<figcaption dir="auto">${escaped}</figcaption>`));
  assert.ok(html.includes(`<a data-block="a1" dir="auto">${escaped}</a>`));
  assert.ok(html.includes('href="/live.css?x=&quot;&amp;y=2"'));
});

test('URL policies allow relative links and raster sources without active schemes', () => {
  for (const url of ['javascript:unsafe', ' JAVASCRIPT:unsafe', 'java\nscript:unsafe', 'data:text/html,unsafe',
    '//example.invalid/a', '/\\example.invalid/a', 'https://', 'blob:unsafe']) {
    assert.equal(sanitizeHref(url), '', url);
    assert.equal(sanitizeSrc(url), '', url);
  }
  for (const url of ['/a?x=1&y=2', '../card.png', 'HTTPS://example.invalid/card.png']) {
    assert.equal(sanitizeHref(url), url);
    assert.equal(sanitizeSrc(url), url);
  }
  assert.equal(sanitizeHref('#s1'), '#s1');
  assert.equal(sanitizeHref('mailto:help@example.invalid'), 'mailto:help@example.invalid');
  assert.equal(sanitizeHref('tel:+1234'), 'tel:+1234');
  assert.equal(sanitizeSrc('tel:+1234'), '');
  assert.equal(sanitizeSrc('data:image/svg+xml;base64,AAAA'), '');
  const src = createM1Page().blocks[2].src;
  assert.equal(sanitizeSrc(src), src);
  assert.equal(sanitizeHref(src), '');
});

test('only the frame with a focal point styles a crop', () => {
  const section = createM1Page();
  delete section.layout.frames.wide.places.img.focal;
  const [queries] = renderLiveCss(section).split('@supports not');
  const [compact, wide] = queries.split('@container page (width >= 48em) {');
  assert.match(compact, /aspect-ratio: 2 \/ 1; object-fit: cover; object-position: 50% 50%;/);
  assert.doesNotMatch(wide, /aspect-ratio|object-fit|object-position/);
});

test('fixed frames emit only the chosen placements, focal points and stacking', () => {
  const section = createM1Page();
  section.layout.frames.wide.places.h1.z = 2;
  const wide = renderLiveCss(section, { frame: 'wide' });
  const compact = renderLiveCss(section, { frame: 'compact' });
  // No frame query; the word fit's container (large text only, for heading sizes) picks no frame.
  assert.doesNotMatch((wide + compact).replaceAll(FIT_WORDS, ''), /@media|@container|container-type/);
  assert.match(wide, /--agility-cols: 24;/);
  assert.doesNotMatch(wide, /--agility-cols: 8;/);
  assert.match(wide, /:nth-child\(1\) \{ grid-area: 1 \/ 2 \/ 4 \/ 12; z-index: 2/);
  assert.match(wide, /object-position: 50% 40%/);
  assert.match(compact, /--agility-cols: 8;/);
  assert.doesNotMatch(compact, /--agility-cols: 24;/);
  assert.match(compact, /:nth-child\(1\) \{ grid-area: 1 \/ 1 \/ 3 \/ 9; z-index: auto/);
  assert.match(compact, /object-position: 50% 50%/);
});

test('an unpinned compact frame derives from wide, crops at its focal point, and unplaced blocks stack after', () => {
  const section = createM1Page();
  section.layout.frames.compact = { cols: 8 };
  delete section.layout.frames.wide.places.a1;
  const wide = renderLiveCss(section, { frame: 'wide' });
  const compact = renderLiveCss(section, { frame: 'compact' });
  assert.match(wide, /:nth-child\(4\) \{ grid-area: 8 \/ 1 \/ 9 \/ 25;/);
  assert.match(compact, /:nth-child\(1\) \{ grid-area: 1 \/ 1 \/ 4 \/ 9;/);
  assert.match(compact, /:nth-child\(3\) \{ grid-area: 7 \/ 1 \/ 11 \/ 9;/);
  assert.match(compact, /:nth-child\(4\) \{ grid-area: 11 \/ 1 \/ 12 \/ 9;/);
  const crop = 'aspect-ratio: 2 \\/ 1; object-fit: cover; object-position: 50% 40%;';
  assert.match(compact, new RegExp(`:nth-child\\(3\\) > [^{]+\\{ ${crop} \\}`));
});
