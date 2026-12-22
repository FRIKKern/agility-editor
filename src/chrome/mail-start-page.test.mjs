import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { instantiateTemplate, listBlockTemplates } from '../core/block-templates.js';
import { buildSurfaceExport } from '../core/surface-export.js';
import { createM1Page } from '../model/m1-page.js';
import { renderMailHtml } from '../ops/mail-render.js';
import { blockNames } from './block-name.js';
import { mailFrameDoc } from './mail-frame.js';
import { createMailPreviewPanel } from './mail-preview-panel.js';
import { inspectSection, own } from './mail-preview-view.js';
import { surfaceParity } from './surface-parity-checks.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const DESCRIBED = 'Image shown as its description. '
  + 'Choose a readable image file or give it a web address.';
const OMITTED = 'Image left out. Add one to show it in Email.';
const TOP = 'Links to the top of this email. Some mail apps ignore links within a message.';
const ALT = 'A triangle centered on a plain background.';
/** @type {NonNullable<Parameters<typeof buildSurfaceExport>[1]>} */
const exportOptions = { emailTheme: { ink: [240, 240, 240], paper: [16, 16, 16] } };
const inspect = (section, context = undefined) => inspectSection(section, context, section.blocks);

test('the default starting page previews as an email: an attached image and a return link', () => {
  const page = createM1Page();
  const { html, findings } = inspect(page);
  assert.ok(html, 'the Email preview renders');
  assert.doesNotMatch(html, /data:/i, 'mail never carries a data: URL');
  assert.match(html, /<img src="cid:agility-1@article\.invalid"/);
  assert.ok(html.includes(`alt="${ALT}"`));
  assert.match(html, /<a href="#" [^>]*>Return to the top<\/a>/);
  assert.match(html, /<td data-columns="2">.*data-block-id="p1".*<\/div>.*data-block-id="img"/);
  assert.deepEqual(findings, [{ blockId: 'a1', message: TOP }]);
  // The rows name blocks the way the canvas does.
  const { document } = new JSDOM('').window;
  const panel = createMailPreviewPanel(document);
  panel.sync({ section: page });
  const rows = [...panel.element.querySelectorAll('[data-slot=agility-mail-findings] li > span')];
  assert.equal(rows[0].textContent, `Return to the top — ${TOP}`);
  assert.deepEqual(surfaceParity(page).email.differences.map(({ blockId }) => blockId), ['a1']);
});

test('invalid raster bytes keep their image description in every casing', () => {
  for (const protocol of ['DATA:', 'Data:']) {
    const page = createM1Page();
    page.blocks[2].src = `${protocol}image/png;base64,AAAA`;
    const { html, findings } = inspect(page);
    assert.match(html, /<p style="font-style: italic; margin-top: 0;" dir="auto">Image: /);
    assert.doesNotMatch(html, /data:/i);
    assert.ok(findings.some(({ blockId, message }) => blockId === 'img' && message === DESCRIBED));
  }
});

test('every Block template renders in Email when added to the starting page', () => {
  for (const { id, title } of listBlockTemplates()) {
    const draft = { section: createM1Page(), schema: { type: 'page', fields: [] }, doc: {} };
    const { state, blockIds } = instantiateTemplate(id, draft);
    const { html, findings } = inspect(state.section, state);
    assert.ok(html, `${title}: ${findings.map(({ message }) => message).join(' ')}`);
    for (const blockId of blockIds) assert.ok(html.includes(`data-block-id="${blockId}"`), blockId);
    if (id === 'split-feature') {
      assert.match(html, /<h2 style="[^"]+" dir="auto">Feature title<\/h2>/);
      assert.match(html, /<p dir="auto">Describe the feature\.<\/p>/);
      const images = [...new JSDOM(html).window.document.images];
      assert.deepEqual(images.map(image => image.alt), [ALT], 'only the starter image');
      assert.doesNotMatch(html, /No image yet/);
      assert.deepEqual(findings.at(-1), { blockId: blockIds[2], message: OMITTED });
    }
  }
});

test('a figure with an absent or blank source keeps its row and caption', () => {
  const figure = { id: 'cover', type: 'figure' };
  for (const src of [undefined, null, '', ' \t']) {
    /** @type {import('../ops/mail-render.js').MailFallback[]} */ const fallbacks = [];
    const html = renderMailHtml([{ ...figure, content: { src, anchor: 'chapter' } }], { fallbacks });
    assert.match(html, /<td data-block-id="cover" id="chapter"><p><\/p><\/td>/);
    assert.doesNotMatch(html, /<img/);
    assert.deepEqual(fallbacks, [{ blockId: 'cover', kind: 'image-omitted' }]);
  }
  const html = renderMailHtml([{ ...figure, content: { caption: 'This month' } }]);
  assert.match(html, /<td data-block-id="cover"><p dir="auto">This month<\/p><\/td>/);
});

test('the exported starting page carries the same picture and no data: URL', () => {
  const { email } = buildSurfaceExport(createM1Page(), exportOptions);
  assert.deepEqual(email.findings, []);
  assert.ok(email.html);
  assert.doesNotMatch(email.html, /data:|#s1/i);
  assert.ok(email.html.includes(`src="cid:${email.attachments[0].cid}" alt="${ALT}"`));
});

test('an unsafe image or link still refuses on its own block', () => {
  for (const src of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html,hi', '//x.test/a']) {
    const page = createM1Page();
    page.blocks[2].src = src;
    const { html, findings } = inspect(page);
    assert.equal(html, '', src);
    assert.ok(findings.some(({ blockId, message }) => blockId === 'img' && /allowed mail URL schemes/.test(message)));
    assert.ok(!findings.some(({ message }) => message === DESCRIBED), `${src} is refused, not described`);
  }
});

test('the exported page sends a missing fragment link as text, like the preview', () => {
  const page = createM1Page();
  page.blocks[3].href = '#nowhere';
  const { email } = buildSurfaceExport(page, exportOptions);
  assert.deepEqual(email.findings, []);
  for (const html of [inspect(page).html, email.html]) {
    assert.match(html, /<p(?: style="margin-top: 0;")? dir="auto">Return to the top<\/p>/);
    assert.doesNotMatch(html, /#nowhere/);
  }
});

test('at the bare checkpoint, page-top links are left out and a declared target stays a link', () => {
  const action = { id: 'top', type: 'button', sourceType: 'action', content: { href: '#', label: 'Top' } };
  const hero = { id: 'hero', type: 'card', sourceType: 'hero',
    content: { heading: 'Hi', action: { href: '#story', label: 'Back' } } };
  /** @type {import('../ops/mail-render.js').MailFallback[]} */ const fallbacks = [];
  const html = renderMailHtml([action, hero], { sectionId: 'story', fallbacks });
  assert.doesNotMatch(html, /<a /);
  assert.deepEqual(fallbacks, [{ blockId: 'top', kind: 'page-top-link' }, { blockId: 'hero', kind: 'page-top-link' }]);
  const anchored = { ...hero, content: { ...hero.content, anchor: 'story' } };
  assert.match(renderMailHtml([anchored], { sectionId: 'story' }),
    /<a href="#story" style="[^"]*" dir="auto">Back<\/a>/);
  const root = { ...action, content: { href: '#story', label: 'Top' } };
  assert.throws(() => renderMailHtml([root]), { code: 'broken-anchor' }, 'without a section id it stays refused');
});

test('a page-top link keeps its words and explains the change of destination once', () => {
  for (const [href, label] of [['#', 'Top'], ['#s1', 'Back up']]) {
    const page = createM1Page();
    Object.assign(page.blocks[3], { href, label });
    const { html, findings } = inspect(page);
    const doc = new JSDOM(html).window.document;
    assert.equal(doc.querySelector('[data-block-id=a1] a[href="#"]').textContent, label, href);
    assert.deepEqual(findings.filter(({ blockId }) => blockId === 'a1'), [{ blockId: 'a1', message: TOP }]);
  }
  // With no words to read, it draws nothing for readers on /live and in Terminal, so Email has nothing to leave out.
  const page = createM1Page();
  Object.assign(page.blocks[3], { href: '#s1', label: ' \u200b' });
  const { html, findings } = inspect(page);
  assert.ok(!html.includes('data-block-id="a1"'));
  assert.deepEqual(findings.filter(({ blockId }) => blockId === 'a1'), []);
});

test('a Hero\'s action with an absolute link is a filled button in the message and in the preview', () => {
  const page = createM1Page();
  Object.assign(page.blocks[3], { href: 'https://example.com/start', tone: 'lead' });
  const { html, findings } = inspect(page);
  assert.ok(!findings.some(({ blockId }) => blockId === 'a1'), 'a button is no difference from Web');
  assert.match(html, new RegExp('<td data-block-id="a1"><table role="presentation" cellpadding="0" cellspacing="0" '
    + 'border="0" style="margin: 16px 0;"><tr><td style="border: 2px solid; mso-padding-alt: 12px 24px; '
    + 'background-color: CanvasText;"><a href="https://example.com/start" style="display: inline-block; '
    + 'padding: 12px 24px; font-weight: bold; background-color: CanvasText; color: Canvas; text-decoration: none;"'
    + ' dir="auto">Return to the top</a>'
    + '</td></tr></table></td>'));
  const { window } = new JSDOM('');
  const frame = new window.DOMParser().parseFromString(mailFrameDoc(html), 'text/html');
  const buttons = frame.querySelectorAll('[data-block-id="a1"] table td > a');
  assert.equal(buttons.length, 1, 'drawn once in the frame');
  const [button] = buttons;
  assert.equal(button.textContent, 'Return to the top');
  assert.equal(button.getAttribute('href'), 'https://example.com/start');
  assert.equal(button.parentElement.style.border, '2px solid');
  assert.equal(button.style.fontWeight, 'bold');
  const { email } = buildSurfaceExport(page, { emailTheme: { ink: [240, 240, 240], paper: [16, 16, 16] } });
  assert.deepEqual([email.findings, email.compatibility?.findings], [[], []], 'the export keeps a safe stack');
  assert.match(email.html, /<!--\[if mso\]><table role="presentation" width="600">/);
  // Any other Action is Web's chip: smaller, with regular words and a 1px outline for apps that drop the fill.
  delete page.blocks[3].tone;
  const chip = new window.DOMParser().parseFromString(mailFrameDoc(inspect(page).html), 'text/html')
    .querySelector('[data-block-id="a1"] table td > a');
  assert.deepEqual([chip?.textContent, chip?.parentElement?.style.border, chip?.style.fontWeight, chip?.style.padding],
    ['Return to the top', '1px solid', '', '4px 8px']);
});

test('only an absolute link with words is a button or a chip and relative destinations become text', () => {
  const node = (href, label = 'Go') => ({ id: 'go', type: 'action', content: { href, label } });
  for (const href of ['https://example.com/a', 'http://example.com/', 'mailto:team@example.com', 'tel:+4712345678'])
    assert.match(renderMailHtml([node(href)]), /<table role="presentation" [^>]*><tr><td style="border/, href);
  for (const href of ['/start', 'start.html', '?q=1'])
    assert.ok(renderMailHtml([node(href)]).includes('<td data-block-id="go"><p dir="auto">Go</p></td>'), href);
  assert.match(renderMailHtml([node('https://example.com/', ' ')]),
    /<a href="https:\/\/example.com\/" dir="auto"> <\/a>/);
  const hero = { id: 'hero', type: 'card', sourceType: 'hero',
    content: { heading: 'Hi', action: { href: 'https://example.com/start', label: 'Learn more' } } };
  assert.match(renderMailHtml([hero]),
    /<h2 dir="auto">Hi<\/h2><table role="presentation" .*>Learn more<\/a><\/td><\/tr><\/table>/);
});

test('the email draws the description as its one italic line', () => {
  const { window } = new JSDOM('');
  const page = createM1Page();
  page.blocks[2].src = 'data:image/png;base64,AAAA';
  const { html } = inspect(page);
  const mail = new window.DOMParser().parseFromString(html, 'text/html');
  const italic = [...mail.querySelectorAll('[style]')].filter((node) => /italic/.test(node.getAttribute('style')));
  assert.deepEqual(italic.map((node) => [node.localName, node.textContent]), [['p', `Image: ${ALT}`]]);
});

test('a row names a block by its canvas label, else its type, never its id', () => {
  const blocks = [{ id: 'w1', type: 'rich-text' }, { id: 'h', type: 'heading', heading: 'Hello' }, { id: 'x' }];
  const names = blockNames(blocks, (block) => own(block, 'id'));
  assert.deepEqual(['w1', 'h', 'x', 'gone'].map((id) => names.get(id)),
    ['Rich text', 'Hello', 'Block', undefined]);
});
