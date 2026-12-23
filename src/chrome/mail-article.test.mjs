import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createM1Page } from '../model/m1-page.js';
import { LIGHT_PAPER } from '../ops/mail-article.js';
import { SERIF } from '../model/article.js';
import { validateMailHtml } from '../ops/mail-markup.js';
import { buildSurfaceExport } from '../core/surface-export.js';
import { mailFrameDoc } from './mail-frame.js';
import { inspectSection } from './mail-preview-view.js';
import { createMailPreviewPanel } from './mail-preview-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const read = html => new JSDOM(html).window.document;
const inspect = section => inspectSection(section, undefined, section.blocks);
const exported = section => buildSurfaceExport(section, {
  emailTheme: { ink: [242, 242, 242], paper: [10, 10, 10] },
}).email;

function article() {
  const page = createM1Page();
  for (const frame of Object.values(page.layout.frames)) frame.places = {};
  page.blocks.splice(2, 0, { type: 'quote', id: 'q', text: 'Slow down & read.', attribution: 'Editor' });
  return page;
}

test('the checked preview and exported email share one inline article and real attachment', () => {
  const page = article(), preview = inspect(page), email = exported(page);
  ok(preview.html && email.html, JSON.stringify([preview.findings, email.findings, email.compatibility]));
  ok(email.html.includes(preview.html));
  deepEqual(email.attachments, preview.attachments);
  equal(validateMailHtml(preview.html).ok, true);
  const doc = read(email.html), table = doc.querySelector('table');
  const style = table.getAttribute('style');
  ok(doc.body.getAttribute('style').includes(LIGHT_PAPER));
  ok(style.includes(SERIF) && style.includes(LIGHT_PAPER));
  match(style, /font-size: 20px; font-size: 1.25rem; line-height: 1.65;/);
  match(style, /background-color: light-dark\(.+\); color: light-dark\(.+\);/);
  equal(doc.querySelector('h1').style.fontSize, '2.5rem');
  const quote = doc.querySelector('[data-block-id=q]');
  equal(quote.style.textAlign, 'center');
  equal(quote.style.fontSize, '1.875rem');
  equal(quote.querySelector('p').style.fontStyle, 'italic');
  equal(quote.querySelector('p').textContent, 'Slow down & read.');
  const image = doc.querySelector('img');
  equal(image.alt, page.blocks[3].alt);
  equal(image.hasAttribute('width'), false);
  equal(image.style.width, '', 'keep the 360px picture at its natural width in a wider column');
  equal(image.style.maxWidth, '100%', 'shrink to the column on a small screen');
  equal(image.style.height, 'auto');
  const caption = image.nextElementSibling;
  equal(caption.style.fontSize, '1.0625rem');
  equal(caption.textContent, page.blocks[3].caption);
  match(caption.getAttribute('style'), /color: light-dark\(/);
  equal(email.attachments.length, 1);
  const [part] = email.attachments;
  equal(image.getAttribute('src'), 'cid:' + part.cid);
  equal(part.contentDisposition, 'inline');
  equal(part.encoding, 'base64');
  equal(`data:${part.contentType};base64,${part.content}`, page.blocks[3].src);
  ok(!email.html.includes('data:image/'));
  match(preview.envelope.multipart.plainText.body, /Return to the top/);
  match(doc.querySelector('h1').getAttribute('style'), /font-size: 40px;/);
  equal(doc.querySelector('a').textContent, 'Return to the top');
  equal(doc.querySelector('a').getAttribute('href'), '#');
  ok(!validateMailHtml(preview.html.replace('font-size: 40px', 'font-size: 3px')).ok);
  ok(!validateMailHtml(preview.html.replace('cid:' + part.cid, 'cid:unlisted')).ok);
});

test('local pictures paint without unlocking network images and the export callback gets the exact bytes', () => {
  const section = createM1Page(), doc = read('');
  const received = [];
  section.blocks.push({ type: 'figure', id: 'net', src: 'https://example.test/image', alt: 'Hosted' });
  const panel = createMailPreviewPanel(doc, { onExportHtml: result => received.push(result) });
  doc.body.append(panel.element);
  panel.sync({ section });
  const frame = panel.element.querySelector('iframe');
  const region = /** @type {HTMLElement} */ (frame.closest('[data-slot=agility-mail-content]'));
  ok(region instanceof doc.defaultView.HTMLElement);
  ok(parseFloat(region.style.scrollPaddingBlock) >= 4, 'rounding leaves the whole focused link inside its scroller');
  const parsed = read(frame.getAttribute('srcdoc'));
  equal(parsed.querySelector('img').getAttribute('src'), section.blocks[2].src);
  const policy = parsed.querySelector('meta[http-equiv]').content;
  match(policy, /img-src data:;/);
  ok(!policy.includes('https:'));
  equal(parsed.querySelectorAll('img')[1].alt, 'Hosted');
  const button = panel.element.querySelector('[aria-label="Export email HTML"] [data-slot=button]');
  button.dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
  equal(received.length, 1);
  deepEqual(received[0].attachments, inspect(section).attachments);
  ok(received[0].html.includes('cid:' + received[0].attachments[0].cid));
});

test('the article keeps valid external actions and escapes labels even alongside a blocked picture', () => {
  const page = article();
  Object.assign(page.blocks.at(-1), { href: 'https://example.test/start?a=1&b=2', label: 'Open <now>' });
  const { html } = inspect(page);
  const link = read(html).querySelector('a');
  equal(link.getAttribute('href'), page.blocks.at(-1).href);
  equal(link.textContent, 'Open <now>');
  equal(link.childElementCount, 0);
  page.blocks[3].src = 'cid:agility-1@article.invalid';
  equal(inspect(page).html, '');
});

test('only matching inline parts travel to the frame, including in dark mode', () => {
  const page = article(), image = page.blocks[3];
  page.blocks.push({ ...image, id: 'empty', alt: '', caption: 'Caption without a description' },
    { ...image, id: 'decoration', decorative: true, alt: '' });
  const { html, attachments } = inspect(page);
  equal(attachments.length, 2);
  const [first, second] = attachments;
  ok(first.cid !== second.cid);
  const doc = read(mailFrameDoc(html, { dark: true, attachments }));
  equal(doc.querySelector('meta[name=color-scheme]').content, 'dark');
  equal(doc.querySelector('[data-block-id=empty] img'), null);
  equal(doc.querySelector('[data-block-id=decoration] img').alt, '');
  deepEqual([...doc.querySelectorAll('img')].map(img => img.getAttribute('src')), [image.src, image.src]);
  const corrupt = [{ ...first, content: 'AAAA' }, { ...second, cid: first.cid }];
  const safe = read(mailFrameDoc(html, { attachments: corrupt }));
  equal(safe.querySelectorAll('img[src^="data:"]').length, 0);
  ok(!validateMailHtml(html.replace('cid:' + first.cid, 'cid:' + second.cid)).ok);
});

test('export and both preview schemes keep the reader’s 32px side gutters', () => {
  const page = article(), { html, attachments } = inspect(page);
  const frames = [false, true].map(dark => mailFrameDoc(html, { dark, attachments }));
  for (const source of [exported(page).html, ...frames]) {
    const { style } = read(source).body;
    deepEqual([style.marginLeft, style.marginRight], ['32px', '32px']);
  }
});

test('filled actions lose the underline for top links and external destinations', () => {
  for (const href of ['#', 'https://example.test/visit']) {
    const page = article();
    page.blocks.at(-1).href = href;
    const { html } = inspect(page);
    for (const source of [exported(page).html, mailFrameDoc(html)]) {
      const link = read(source).querySelector('a');
      ok(link.style.backgroundColor);
      equal(link.style.textDecoration, 'none');
    }
  }
});

test('the text and figure stay side by side, from the text’s own edge to the other gutter', () => {
  const { html } = inspect(createM1Page());
  const doc = read(mailFrameDoc(html));
  const band = doc.querySelector('[data-columns="2"] > div');
  const widths = [...band.children].map(child => parseFloat(child.style.maxWidth));
  equal(widths.length, 2);
  const total = widths[0] + widths[1];
  equal(parseFloat(band.style.maxWidth), total);
  const gutter = parseFloat(doc.body.style.marginLeft);
  equal(600 - 2 * gutter, total);
  ok(total > 375 - 2 * gutter, 'phone columns wrap');
});

test('a site-only lead action stays larger than body type in an article', () => {
  const page = article();
  Object.assign(page.blocks.at(-1), { tone: 'lead', href: '/guide', label: 'Read the guide' });
  const doc = read(inspect(page).html);
  const lead = doc.querySelector('[data-block-id=a1] p');
  equal(lead.textContent, 'Read the guide');
  equal(lead.style.fontWeight, 'bold');
  match(lead.style.fontSize, /rem$/);
  ok(parseFloat(lead.style.fontSize) > parseFloat(doc.querySelector('table').style.fontSize));
});
