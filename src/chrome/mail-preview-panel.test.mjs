import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { planMailPreview } from '../core/mail-preview.js';
import { renderMailHtml } from '../ops/mail-render.js';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const markup = '<img src="/preview-probe">';
const section = {
  id: 'story', type: 'section', preheader: markup + ' Trail notes.'.repeat(12),
  layout: { mode: 'place' },
  blocks: [
    { id: 'heading', type: 'heading', heading: markup },
    { id: 'read', type: 'action', label: 'Read the guide', href: '#missing', features: ['rounded-borders'] },
    { id: 'hero', type: 'hero', action: { id: 'nested', type: 'action', label: 'More', href: '#missing' } },
    { id: 'image', type: 'figure', alt: 'Trail map', src: '/preview-probe' },
  ],
};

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
    window.statusNode = q('p[role="status"]');
    window.shell = (label) => 'ui-segmented-control[aria-label="' + label + '"]';
    window.findings = q('[aria-label="Email findings"]');
    window.exportSlot = q('ui-button[aria-label="Export email HTML"] [data-slot="button"]');
    window.buttonLabels = () => Array.from(findings.querySelectorAll('ui-button'), (b) => b.getAttribute('aria-label'));
  })()`);

  const disabled = () => evaluate('exportSlot.hasAttribute("data-disabled")');
  const exportButton = 'ui-button[aria-label="Export email HTML"] [data-slot="button"]';
  const choice = (label, value) => `ui-segmented-control[aria-label="${label}"] [value="${value}"]`;
  const mobile = choice('Email preview width', 'mobile');
  const darkOn = choice('Dark-mode check', 'on');
  const darkOff = choice('Dark-mode check', 'off');
  const { checkpoint: { mail, sheets } } = planMailPreview(section);
  const html = renderMailHtml(mail.chunks.flatMap(({ nodes }) => nodes), { expectedSpec: mail.ledger });

  await t.test('renders the planned sheets, escaped source, real byte budget and accessible controls', async () => {
    assert.equal(await disabled(), true);
    await evaluate('sync()');
    assert.equal(await evaluate('statusNode.getAttribute("aria-live")'), 'polite');
    assert.equal(await evaluate('q("pre").textContent'), html);
    assert.equal(await evaluate('q("pre").childElementCount'), 0);
    assert.equal(await evaluate('q("[aria-label=\\"Inbox snippet\\"]").textContent'), sheets.desktop.snippet.text);
    assert.equal(await evaluate('q("[aria-label=\\"Email content preview\\"] h2").textContent'), markup);
    assert.equal(await evaluate('q("img, a")'), null);
    assert.equal(await evaluate('performance.getEntriesByName(location.origin + "/preview-probe").length'), 0);
    assert.equal(await evaluate('q("[data-slot=agility-mail-budget]").textContent'),
      `${Buffer.byteLength(html)} / 102400 Gmail budget bytes · Within budget`);
    assert.match(await evaluate('q("[data-slot=agility-mail-clients]").textContent'), /Outlook desktop: Needs review/);
    assert.match(await evaluate('findings.textContent'), /single-column stack/);
    assert.match(await evaluate('findings.textContent'), /Outlook desktop: degraded support for rounded-borders/);
    const { nodes } = await send('Accessibility.getFullAXTree');
    for (const [role, name] of [['radiogroup', 'Email preview width'], ['radiogroup', 'Dark-mode check'],
      ['button', 'Export email HTML'], ['radio', 'Mobile'], ['radio', 'On']]) {
      assert.ok(nodes.some((node) => node.role?.value === role && node.name?.value === name), `${role}: ${name}`);
    }
    await click(exportButton);
    assert.deepEqual(await evaluate('exports.splice(0)'), [{ html, valid: true }]);
  });

  await t.test('checks width and dark mode in read-only and selects only direct findings', async () => {
    await evaluate(`sync({ readOnly: true, darkModeSpec: { blocks: [
      { id: 'read', kind: 'cta', blendsInDark: true,
        light: { foreground: '--ui-foreground', surface: '--ui-background',
          foregroundLuminance: 0, surfaceLuminance: 1 },
        dark: { foreground: '--ui-foreground', surface: '--ui-background',
          foregroundLuminance: 0.8, surfaceLuminance: 1 } },
    ] } })`);
    assert.equal(await disabled(), true);
    await evaluate('exportSlot.click()');
    assert.deepEqual(await evaluate('exports'), []);
    assert.equal(await evaluate('buttonLabels().filter((label) => label.includes("no anchor target")).length'), 1);
    assert.match(await evaluate('findings.textContent'), /This link has no anchor target/);
    await evaluate(`window.stale = Array.from(findings.querySelectorAll('ui-button [data-slot="button"]'))
      .find((button) => button.textContent.includes('no anchor target'))`);
    const select = 'ui-button[aria-label="read: This link has no anchor target"] [data-slot="button"]';
    await click(select);
    await click(mobile);
    assert.equal(await evaluate(`q(${JSON.stringify(mobile)}).hasAttribute('data-checked')`), true);
    assert.equal(await evaluate('q("[data-slot=agility-mail-sheet]").style.maxWidth'), '375px');
    assert.equal(await evaluate('q("[aria-label=\\"Inbox snippet\\"]").textContent'), sheets.mobile.snippet.text);
    await click(darkOn);
    assert.match(await evaluate('findings.textContent'), /Apple Mail: Declare both schemes/);
    assert.match(await evaluate('findings.textContent'), /read: Use a contrasting outline/);
    await click('ui-button[aria-label^="read: Use a contrasting outline"] [data-slot="button"]');
    await click(darkOff);
    assert.doesNotMatch(await evaluate('findings.textContent'), /contrasting outline|Declare both schemes/);
    await evaluate('sync({ section: { type: "section", id: "other", blocks: [section.blocks[0]] } }); stale.click()');
    assert.deepEqual(await evaluate('selections'), ['read', 'read']);
    assert.equal(await evaluate('q("[data-slot=agility-mail-sheet]").style.maxWidth'), '375px');
  });

  await t.test('reports over-budget, unsupported, and structurally invalid email', async () => {
    await evaluate(`sync({ section: { type: 'section', id: 'long', blocks: Array.from({ length: 30 }, (_, i) => ({
      type: 'paragraph', id: 'p' + i, text: 'é'.repeat(1800),
    })) } })`);
    assert.match(await evaluate('q("[data-slot=agility-mail-budget]").textContent'), /Over budget/);
    await evaluate(`sync({ section: { ...section, blocks: [
      { id: 'widget', type: 'widget', features: ['interactive-widgets'] }, ...section.blocks,
    ] } })`);
    assert.match(await evaluate('findings.textContent'), /widget: this block type has no mail representation/);
    assert.match(await evaluate('findings.textContent'), /unsupported support for interactive-widgets/);
    await evaluate(`sync({ section: { ...section, blocks: [
      { id: 'bad', type: 'action', label: 'Broken', href: 'javascript:0' },
    ] } })`);
    assert.match(await evaluate('findings.textContent'), /outside the allowed mail URL schemes/);
    assert.match(await evaluate('findings.textContent'), /bad: Use a safe link destination/);
    assert.equal(await evaluate('q("pre").textContent'), '');
    assert.equal(await disabled(), true);
    await evaluate('exportSlot.click()');
    assert.deepEqual(await evaluate('exports'), []);
  });

  await t.test('handles missing or sparse state and clears detached controls on destroy', async () => {
    for (const state of ['undefined', 'null', '{}', '{ section: { type: "section" } }',
      '{ section: { type: "section", id: "sparse", blocks: Array(2) } }']) {
      await evaluate(`panel.sync(Object.freeze(${state}))`);
      assert.equal(await disabled(), true);
      assert.equal(await evaluate('statusNode === q("p[role=status]") && !statusNode.hidden'), true);
      assert.doesNotMatch(await evaluate('panel.element.textContent'), /undefined/);
    }
    await evaluate(`
      sync(); panel.destroy(); panel.destroy(); panel.sync({ section }); exportSlot.click(); stale.click();
      q(shell('Email preview width')).dispatchEvent(new CustomEvent('valuechange', { detail: { value: 'desktop' } }));
    `);
    assert.equal(await evaluate('panel.element.isConnected'), false);
    assert.equal(await evaluate('q("pre").textContent'), '');
    assert.deepEqual(await evaluate('[exports, selections]'), [[], ['read', 'read']]);
  });
});
