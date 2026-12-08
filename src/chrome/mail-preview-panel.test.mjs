import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { planMailPreview } from '../core/mail-preview.js';
import { renderMailHtml } from '../ops/mail-render.js';
import { openChrome } from './chrome-test.mjs';
import { inspectSection } from './mail-preview-view.js';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const markup = '<img src="/preview-probe">';
const section = {
  id: 'story', type: 'section', preheader: markup + ' Trail notes.'.repeat(12) + '\u200b',
  layout: { mode: 'place' },
  blocks: [
    { id: 'heading', type: 'heading', heading: markup },
    { id: 'read', type: 'action', label: 'Read the guide', href: '/guide', features: ['rounded-borders'] },
    { id: 'image', type: 'figure', alt: 'Trail map', src: '/preview-probe', intent: { fallbackKind: 'linked-image' } },
  ],
};

test('email preview blocks missing fragment targets in the serialized rows', () => {
  const link = { id: 'jump', type: 'action', label: 'Read more', href: '#missing' };
  const hero = { id: 'hero', type: 'hero' };
  const cases = [
    [{ ...hero, action: link }],
    [{ ...hero, slots: { action: link } }],
    [{ id: 'intro', type: 'heading', heading: 'Intro' }, { ...link, href: '#intro' }],
  ];
  for (const blocks of cases) {
    const { html, findings } = inspectSection({ id: 'story', type: 'section', blocks }, undefined, blocks);
    assert.equal(html, '');
    assert.deepEqual(findings, [{ blockId: blocks.at(-1).id, message: 'This link has no anchor target' }]);
  }
});

// The shared fixture loads BarkUI. Serve the panel's lower-layer imports from a separate module origin.
async function serveModules(t) {
  const server = createServer(async (req, res) => {
    const headers = { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' };
    if (req.url === '/panel.js') {
      res.writeHead(200, headers);
      return res.end(`import { createMailPreviewPanel } from '/src/chrome/mail-preview-panel.js';
        globalThis.createMailPreviewPanel = createMailPreviewPanel;`);
    }
    const path = /^\/src\/(?:chrome|core|ops|model)\/[\w-]+\.js$/.exec(req.url)?.[0];
    if (path) {
      try {
        const body = await readFile(new URL(`../..${path}`, import.meta.url));
        res.writeHead(200, headers);
        return res.end(body);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    res.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return `http://127.0.0.1:${port}/panel.js`;
}

test('BarkUI email preview panel', { skip }, async (t) => {
  const moduleUrl = await serveModules(t);
  const { evaluate, click, send } = await openChrome(t, ['button', 'segmented-control']);
  await evaluate(`(async () => {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.type = 'module';
      script.src = ${JSON.stringify(moduleUrl)};
      script.addEventListener('load', resolve, { once: true });
      script.addEventListener('error', () => reject(new Error('Panel module failed to load')), { once: true });
      document.head.append(script);
    });
    await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
    const freeze = (value) => {
      if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
      return value;
    };
    window.section = freeze(${JSON.stringify(section)});
    window.exports = [];
    window.selections = [];
    window.panel = createMailPreviewPanel(document, {
      onSelectBlock: (id) => selections.push(id),
      onExportHtml: (result) => exports.push(result),
    });
    document.querySelector('main').append(panel.element);
    window.sync = (state = {}) => panel.sync(freeze({ section, ...state }));
    window.q = (selector) => panel.element.querySelector(selector);
    window.part = (name) => q('[data-slot=agility-mail-' + name + ']');
    window.findings = part('findings');
    window.buttonSlot = (label) => q('ui-button[aria-label="' + label + '"] [data-slot="button"]');
    window.exportSlot = buttonSlot('Export email HTML');
    window.sourceSlot = buttonSlot('View HTML source');
    window.controls = () => [exportSlot.hasAttribute('data-disabled'), q('[role=status]').textContent,
      exportSlot.title];
  })()`);

  const choice = (value) => `ui-segmented-control-item[value="${value}"]`;
  const copy = (name) => evaluate(`part('${name}').textContent`);
  const controls = () => evaluate('controls()');
  const disclosure = () => evaluate('[q("pre").hidden, sourceSlot.getAttribute("aria-expanded")]');
  const { checkpoint: { mail, sheets } } = planMailPreview(section);
  const html = renderMailHtml(mail.chunks.flatMap(({ nodes }) => nodes), { expectedSpec: mail.ledger });

  await t.test('shows preview copy, named landmarks, and a BarkUI disclosure', async () => {
    assert.deepEqual(await controls(), [
      true, 'Select a section to preview it as an email.', 'Select a section to export email HTML',
    ]);
    const disabled = 'panel.element.querySelectorAll("ui-segmented-control[disabled]").length';
    assert.equal(await evaluate(disabled), 2);
    await evaluate('sync()');
    assert.equal(await evaluate(disabled), 0);
    assert.deepEqual(await controls(), [false, 'Email preview ready to export.', 'Export email HTML']);
    assert.equal(await evaluate('q("ui-field-label").textContent'), 'Dark-mode checks');
    assert.equal(await evaluate('part("sheet").querySelector("h3").textContent'), 'Desktop preview (600 px)');
    assert.equal(await copy('snippet'), 'Inbox preview: ' + sheets.desktop.snippet.text);
    assert.equal(await evaluate('part("content").querySelector("h2").textContent'), markup);
    assert.match(await copy('content'), /Image: Trail map/);
    assert.equal(await evaluate('q("img, a")'), null);
    assert.equal(await evaluate('performance.getEntriesByName(location.origin + "/preview-probe").length'), 0);
    assert.match(await copy('budget'), /^Gmail message size: [\d.]+ KB of 100 KB · Won’t be clipped$/);
    assert.match(await copy('clients'), /Apple Mail: No issues/);
    const review = await copy('findings');
    for (const text of ['single-column stack', 'Partially supports rounded corners.',
      'Inbox preview text ends with hidden spacer characters.', 'Uses linked image as an email fallback.']) {
      assert.ok(review.includes(text), text);
    }
    const { nodes } = await send('Accessibility.getFullAXTree');
    for (const [role, name] of [['radiogroup', 'Preview width'], ['radiogroup', 'Dark-mode checks'],
      ['button', 'Export email HTML'], ['button', 'View HTML source'], ['region', 'Email preview'],
      ['region', 'Email content preview'], ['region', 'Email checks'], ['list', 'Email checks to review']]) {
      assert.ok(nodes.some((node) => node.role?.value === role && node.name?.value === name), name);
    }
    assert.deepEqual(await disclosure(), [true, 'false']);
    await click('ui-button[aria-label="View HTML source"] [data-slot="button"]');
    assert.deepEqual(await disclosure(), [false, 'true']);
    assert.deepEqual(await evaluate('[q("pre").textContent, q("pre").childElementCount]'), [html, 0]);
    await evaluate('sourceSlot.click(); exportSlot.click()');
    assert.deepEqual(await disclosure(), [true, 'false']);
    assert.deepEqual(await evaluate('exports.splice(0)'), [{ html, valid: true }]);
  });

  await t.test('keeps width, findings and dark-mode checks usable in read-only mode', async () => {
    await evaluate('sync({ readOnly: true }); exportSlot.click()');
    assert.deepEqual(await controls(), [
      true, 'Email preview ready. Export is disabled in read-only mode.', 'Export is disabled in read-only mode',
    ]);
    const [text, slot, host, message] = await evaluate(`(() => {
      const b = q('[title="Select block read on the canvas"]');
      b.click();
      const host = b.parentElement;
      return [b.textContent, b.ariaLabel, host.ariaLabel, host.previousElementSibling.textContent];
    })()`);
    assert.equal(text, 'Select block');
    assert.match(message, /^Block read: Outlook desktop: Partially supports rounded corners\./);
    assert.equal(slot, 'Select block read: ' + message.slice('Block read: '.length));
    assert.equal(host, slot);
    await click(choice('mobile'));
    assert.equal(await evaluate('part("sheet").style.maxWidth'), '375px');
    assert.equal(await copy('snippet'), 'Inbox preview: ' + sheets.mobile.snippet.text);
    await click(choice('on'));
    assert.equal(await evaluate('part("dark-note").hidden'), false);
    assert.equal(await copy('dark-note'), 'Dark-mode color contrast could not be checked for this preview.');
    await evaluate(`sync({ darkModeSpec: { blocks: [] } })`);
    assert.equal(await evaluate('part("dark-note").hidden'), true);
    assert.match(await copy('findings'), /Uses a fallback for automatic dark-mode colors/);
    await click(choice('off'));
    assert.doesNotMatch(await copy('findings'), /automatic dark-mode colors/);
    assert.deepEqual(await evaluate('[exports, selections.splice(0)]'), [[], ['read']]);
  });

  await t.test('ignores moved, detached and superseded buttons', async () => {
    assert.deepEqual(await evaluate(`(() => {
      sync();
      const other = createMailPreviewPanel(document);
      panel.element.after(other.element);
      const select = q('[title="Select block read on the canvas"]');
      const buttons = [exportSlot, sourceSlot, select];
      const press = (b) => {
        b.click();
        if (!q('pre').hidden) throw new Error('Source button reacted outside its container');
      };
      const move = (node, parent, b) => {
        const original = node.parentElement;
        parent.append(node);
        press(b);
        original.append(node);
      };
      for (const b of buttons) {
        move(b, b.parentElement.parentElement, b);
        move(b.parentElement, part('content'), b);
      }
      const row = select.closest('li');
      move(row, other.element.querySelector('[data-slot=agility-mail-findings]'), select);
      panel.element.remove();
      buttons.forEach(press);
      other.element.before(panel.element);
      sync();
      findings.append(row);
      press(select);
      row.remove();
      other.destroy();
      return [exports, selections];
    })()`), [[], []]);
  });

  await t.test('describes clipped, invalid, and missing email', async () => {
    await evaluate(`sync({ section: { ...section, blocks: Array.from({ length: 30 }, (_, i) => ({
      type: 'paragraph', id: 'p' + i, text: 'é'.repeat(1800),
    })) } })`);
    assert.match(await copy('budget'), /May be clipped in Gmail/);
    await evaluate(`sync({ section: { ...section, blocks: [
      { id: 'widget', type: 'widget', features: ['interactive-widgets'] },
    ] } }); exportSlot.click()`);
    assert.match(await copy('findings'), /Block widget: this block type has no mail representation/);
    assert.match(await copy('findings'), /Does not support interactive controls/);
    assert.equal(await copy('budget'), 'Gmail message size unavailable until preview is ready.');
    assert.deepEqual(await controls(), [true, 'Email preview unavailable. Fix the issues below to export.',
      'Fix the issues below before exporting email HTML']);
    for (const state of ['undefined', 'null', '{ section: { type: "section", id: "sparse", blocks: Array(2) } }']) {
      await evaluate(`panel.sync(Object.freeze(${state}))`);
      assert.equal((await controls())[0], true);
      assert.doesNotMatch(await evaluate('panel.element.textContent'), /undefined/);
    }
    await evaluate('panel.destroy(); panel.destroy(); panel.sync({ section }); exportSlot.click(); sourceSlot.click()');
    assert.deepEqual(await evaluate('[panel.element.isConnected, q("pre").textContent, exports]'), [false, '', []]);
  });
});
