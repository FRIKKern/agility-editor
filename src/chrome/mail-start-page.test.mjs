import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { instantiateTemplate, listBlockTemplates } from '../core/block-templates.js';
import { buildSurfaceExport } from '../core/surface-export.js';
import { createM1Page } from '../model/m1-page.js';
import { renderMailHtml } from '../ops/mail-render.js';
import { blockNames } from './block-name.js';
import { createMailPreviewPanel } from './mail-preview-panel.js';
import { inspectSection, own, previewContent } from './mail-preview-view.js';
import { surfaceParity } from './surface-parity-checks.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const DESCRIBED = 'Image shown as its description.';
const OMITTED = 'Image left out. Add one to show it in Email.';
const AS_TEXT = 'Link to the top of the page shown as text.';
const ALT = 'A triangle centered on a plain background.';
const inspect = (section, context = undefined) => inspectSection(section, context, section.blocks);

test('the default starting page previews as an email: its image by description, its top link as words', () => {
  const page = createM1Page();
  const { html, findings, anchorConflict } = inspect(page);
  assert.ok(html, 'the Email preview renders');
  assert.equal(anchorConflict, false);
  assert.doesNotMatch(html, /data:/i, 'mail never carries a data: URL');
  assert.doesNotMatch(html, /href="#s1"|<img/);
  assert.match(html, new RegExp(`<p style="font-style: italic;">Image: ${ALT}</p><p>A study in simple shapes\\.</p>`));
  assert.match(html, /<td data-block-id="a1"><p>Return to the top<\/p>/);
  assert.deepEqual(findings.slice(1), [{ blockId: 'img', message: DESCRIBED }, { blockId: 'a1', message: AS_TEXT }]);
  // The rows name blocks the way the canvas does.
  const { document } = new JSDOM('').window;
  const panel = createMailPreviewPanel(document);
  panel.sync({ section: page });
  const rows = [...panel.element.querySelectorAll('[data-slot=agility-mail-findings] li > span')];
  assert.deepEqual(rows.slice(1, 3).map((row) => row.textContent),
    [`Figure — ${DESCRIBED}`, `Return to the top — ${AS_TEXT}`]);
  assert.deepEqual(surfaceParity(page).email.differences.slice(1).map(({ blockId }) => blockId), ['img', 'a1']);
});

test('all casing of a raster data scheme uses the image description', () => {
  for (const protocol of ['DATA:', 'Data:']) {
    const page = createM1Page();
    page.blocks[2].src = `${protocol}image/png;base64,AAAA`;
    const { html, findings } = inspect(page);
    assert.match(html, /<p style="font-style: italic;">Image: /);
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
      assert.match(html, /<h2>Feature title<\/h2>/);
      assert.match(html, /<p>Describe the feature\.<\/p>/);
      assert.doesNotMatch(html, /<img|No image yet/);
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
  assert.match(html, /<td data-block-id="cover"><p>This month<\/p><\/td>/);
});

test('the exported starting page carries the same fallback and no data: URL', () => {
  const { email } = buildSurfaceExport(createM1Page(), { emailTheme: { ink: [240, 240, 240], paper: [16, 16, 16] } });
  assert.deepEqual(email.findings, []);
  assert.ok(email.html);
  assert.doesNotMatch(email.html, /data:|#s1/i);
  assert.match(email.html, new RegExp(`Image: ${ALT}`));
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
  const page = createM1Page();
  page.blocks[3].href = '#nowhere';
  assert.deepEqual(inspect(page).findings.slice(1),
    [{ blockId: 'img', message: DESCRIBED }, { blockId: 'a1', message: 'This link has no anchor target' }]);
});

test('a bare # link and a card action to the section root read as words; a declared target stays a link', () => {
  const action = { id: 'top', type: 'button', sourceType: 'action', content: { href: '#', label: 'Top' } };
  const hero = { id: 'hero', type: 'card', sourceType: 'hero',
    content: { heading: 'Hi', action: { href: '#story', label: 'Back' } } };
  /** @type {import('../ops/mail-render.js').MailFallback[]} */ const fallbacks = [];
  const html = renderMailHtml([action, hero], { sectionId: 'story', fallbacks });
  assert.doesNotMatch(html, /<a /);
  assert.deepEqual(fallbacks, [{ blockId: 'top', kind: 'page-top-link' }, { blockId: 'hero', kind: 'page-top-link' }]);
  const anchored = { ...hero, content: { ...hero.content, anchor: 'story' } };
  assert.match(renderMailHtml([anchored], { sectionId: 'story' }), /<a href="#story">Back<\/a>/);
  const root = { ...action, content: { href: '#story', label: 'Top' } };
  assert.throws(() => renderMailHtml([root]), { code: 'broken-anchor' }, 'without a section id it stays refused');
});

test('a page-top link without visible words refuses on its block', () => {
  for (const href of ['#', '#s1']) {
    const page = createM1Page();
    Object.assign(page.blocks[3], { href, label: ' \u200b' });
    const { html, findings } = inspect(page);
    assert.equal(html, '');
    assert.deepEqual(findings.at(-1), { blockId: 'a1', message: 'A page-top link needs nonempty text.' });
    assert.ok(!findings.some(({ message }) => message === AS_TEXT));
  }
});

test('the preview mounts the description as an italic line', () => {
  const { window } = new JSDOM('');
  const { html } = inspect(createM1Page());
  const parts = previewContent(window.document, new window.DOMParser(), html);
  const line = parts.find((node) => node.textContent === `Image: ${ALT}`);
  assert.equal(line?.style.fontStyle, 'italic');
  assert.ok(parts.filter((node) => node !== line).every((node) => !node.style.fontStyle));
});

test('a row names a block by its canvas label, else its type, never its id', () => {
  const blocks = [{ id: 'w1', type: 'rich-text' }, { id: 'h', type: 'heading', heading: 'Hello' }, { id: 'x' }];
  const names = blockNames(blocks, (block) => own(block, 'id'));
  assert.deepEqual(['w1', 'h', 'x', 'gone'].map((id) => names.get(id)),
    ['Rich text', 'Hello', 'Block', undefined]);
});
