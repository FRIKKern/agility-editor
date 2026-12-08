import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { buildStageMatrix, planStageRollback } from '../core/stage-matrix.js';
import { applyTastePreset } from '../ops/taste-presets.js';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const trigger = '[data-slot="select-trigger"][aria-label="Layout preset"]';
const select = 'ui-select[aria-label="Layout preset"]';
const status = '[role="status"][aria-live="polite"]';
const verdict = '[data-slot="agility-taste-verdict"]';
const issues = 'ul[aria-label="Comparison issues"]';
const button = (name) => `ui-button [data-slot="button"][aria-label=${JSON.stringify(name)}]`;
const byLabel = (name) => `ui-button[aria-label=${JSON.stringify(name)}] [data-slot="button"]`;

const section = { blocks: [{ id: 'intro', blocks: [{ id: 'nested' }] }] };
const checkpoint = { stage: 1, surface: 'mail', blocks: section.blocks };
const pass = { ok: true, issues: [] };
const evidence = Object.fromEntries(['web', 'mail', 'tui'].map((key) => [key, {
  checkpoint: { digest: `digest-${key}`, revision: 'rev-1' },
  checks: { parity: pass, accessibility: pass, bindings: pass },
}]));
const fullState = { section, surface: 'mail', checkpoint, evidence, preset: 'editorial' };

/** The shared BarkUI fixture serves chrome files. Serve the panel's full module graph alongside it. */
async function openModules(/** @type {import('node:test').TestContext} */ t) {
  const source = new URL('../../', import.meta.url);
  const server = createServer(async (req, res) => {
    if (req.url === '/src/chrome/taste-test.js') {
      return res.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }).end(`
        import { createTastePanel } from './taste-panel.js';
        window.createTastePanel = createTastePanel;
      `);
    }
    if (!/^\/src\/(?:chrome|core|geometry|model|ops)\/(?:[\w-]+\/)*[\w-]+\.js$/.test(req.url)) {
      return res.writeHead(404).end();
    }
    const file = await readFile(new URL(req.url.slice(1), source)).catch(() => null);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }).end(file);
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return `http://127.0.0.1:${port}/src/chrome/taste-test.js`;
}

test('BarkUI preview stage and taste comparison panel', { skip }, async (t) => {
  const { click, evaluate, send } = await openChrome(t, ['button', 'select']);
  const url = await openModules(t);
  await evaluate(`(async () => {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.type = 'module';
      script.src = ${JSON.stringify(url)};
      script.addEventListener('load', resolve);
      script.addEventListener('error', () => reject(new Error('Could not load taste panel')));
      document.head.append(script);
    });
    await Promise.all(['ui-button', 'ui-select', 'ui-field'].map((part) => customElements.whenDefined(part)));
    window.freeze = (value) => {
      if (value && typeof value === 'object') Object.values(value).forEach(freeze);
      return Object.freeze(value);
    };
    window.fixture = freeze(${JSON.stringify(fullState)});
    window.mount = (selectable = true) => {
      window.panel?.destroy();
      window.calls = [];
      window.panel = createTastePanel(document, {
        onApplyPreset: (result) => calls.push(['apply', result]),
        onPromote: (surface) => calls.push(['promote', surface]),
        onRollback: (surface, plan) => calls.push(['rollback', surface, plan]),
        ...(selectable && { onSelectBlock: (id) => calls.push(['select', id]) }),
      });
      document.querySelector('main').append(panel.element);
    };
    window.sync = (state = {}) => panel.sync(freeze({ ...fixture, ...state }));
  })()`);

  const query = (selector) => `panel.element.querySelector(${JSON.stringify(selector)})`;
  const text = (selector) => evaluate(`${query(selector)}.textContent.trim()`);
  const disabled = (name) => evaluate(`${query(button(name))}.hasAttribute('data-disabled')`);
  const presetValue = () => evaluate(`${query(select)}.value`);

  await t.test('selects a real preset, using the active surface and a frozen Stage 1 artifact', async () => {
    await evaluate('mount(); sync()');
    assert.equal(await presetValue(), 'editorial');
    const { nodes } = await send('Accessibility.getFullAXTree');
    for (const [role, name] of [['combobox', 'Layout preset'], ['button', 'Promote Email'],
      ['button', 'Roll back Terminal'], ['table', 'Stage readiness']]) {
      assert.ok(nodes.some((node) => node.role?.value === role && node.name?.value === name), `${role} ${name}`);
    }
    assert.deepEqual(await evaluate('calls'), []);

    await click(trigger);
    assert.deepEqual(await evaluate(`[...${query(select)}.querySelectorAll('ui-select-item')].map((item) =>
      [item.getAttribute('value'), item.textContent.trim()])`), [
      ['editorial', 'Editorial'], ['feature', 'Feature'], ['compact', 'Compact'],
    ]);
    await click(`${select} ui-select-item[value="feature"]`);
    assert.deepEqual(await evaluate('calls'), [['apply', applyTastePreset(checkpoint, 'feature', 'email')]]);
    assert.equal(await presetValue(), 'feature');

    await evaluate(`sync({ preset: 'feature', checkpoint: { ...fixture.checkpoint, stage: 2 } })`);
    await click(trigger);
    await click(`${select} ui-select-item[value="compact"]`);
    assert.equal(await presetValue(), 'feature');
    assert.match(await text(status), /valid Stage 1 artifact/);
    assert.equal(await evaluate('calls.length'), 1);
  });

  await t.test('gates promotion across Tier 1 and rolls back only a verified checkpoint', async () => {
    await evaluate('mount(); sync()');
    assert.deepEqual(await evaluate(`[...panel.element.querySelectorAll('tbody tr')].map((row) =>
      [...row.cells].slice(0, 4).map((cell) => cell.textContent))`), [
      ['Web', 'Passed', 'Passed', 'Passed'], ['Email', 'Passed', 'Passed', 'Passed'],
      ['Terminal', 'Passed', 'Passed', 'Passed'],
    ]);
    await click(button('Promote Email'));
    await evaluate(`sync({ evidence: { web: fixture.evidence.web, mail: { ...fixture.evidence.mail,
      checks: { ...fixture.evidence.mail.checks, accessibility: { ok: false, issues: [] } } } } })`);
    assert.equal(await text('tr[data-surface="email"] td:nth-child(3)'), 'Blocked');
    for (const name of ['Web', 'Email', 'Terminal']) assert.equal(await disabled(`Promote ${name}`), true);
    assert.equal(await disabled('Roll back Terminal'), true);
    assert.match(await evaluate(`${query(button('Roll back Terminal'))}.title`), /No verified Stage 1 checkpoint/);
    await evaluate(`${query(button('Promote Web'))}.click(); ${query(button('Roll back Terminal'))}.click()`);
    await click(button('Roll back Email'));
    assert.deepEqual(await evaluate('calls'), [
      ['promote', 'email'], ['rollback', 'email', planStageRollback(buildStageMatrix(evidence), 'email')],
    ]);
  });

  await t.test('computes all three verdicts and limits issue navigation to direct blocks', async () => {
    await evaluate(`mount();
      const box = { x: 0, y: 0, w: 10, h: 10, content_w: 8, content_h: 8 };
      const shot = { width: 100, height: 100, blocks: [{ id: 'intro', box },
        { id: 'nested', box: { ...box, y: 20 } }, { id: 'elsewhere', box: { ...box, y: 40 } }] };
      window.web = freeze({ sheet: shot, wide: shot, compact: shot });
      sync({ web, projections: web });`);
    assert.equal(await text(verdict), 'Ready for Stage 2');
    assert.equal(await evaluate(`${query(issues)}.hidden`), true);
    await evaluate(`sync({ web, projections: { ...web, wide: { ...web.wide, width: 150 } } })`);
    assert.equal(await text(verdict), 'Needs refinement');
    assert.match(await text(issues), /Aspect ratio changed/);
    await evaluate(`window.projections = freeze({ ...web, sheet: { ...web.sheet, blocks: [] } });
      sync({ web, projections });`);
    assert.equal(await text(verdict), 'Return to Stage 1');
    assert.match(await text(issues), /Missing block \(Projection · nested\)/);
    assert.match(await text(issues), /Missing block \(Projection · elsewhere\)/);
    assert.deepEqual(await evaluate(`[...${query(issues)}.querySelectorAll('ui-button')].map((node) =>
      node.getAttribute('aria-label'))`), ['Select block intro']);

    await click(byLabel('Select block intro'));
    await evaluate(`window.staleIssue = ${query(byLabel('Select block intro'))};
      sync({ section: { blocks: [] }, web, projections }); staleIssue.click()`);
    assert.deepEqual(await evaluate('calls'), [['select', 'intro']]);
    await evaluate('mount(false); sync({ web, projections })');
    assert.equal(await evaluate(`${query(issues)}.querySelector('ui-button') === null`), true);
  });

  await t.test('keeps the live region and inspection available while read-only, with clean teardown', async () => {
    await evaluate(`mount(); window.live = ${query(status)}; sync()`);
    await click(trigger);
    assert.equal(await evaluate(`${query(trigger)}.getAttribute('aria-expanded')`), 'true');
    await evaluate(`sync({ readOnly: true, preset: 'compact', comparison: {
      decision: 'rollback-to-stage-1', comparisons: [null, { kin: 'sheet', issues: [null,
        { code: 'clipped-content', blockId: 'intro' }, {}] }],
    } })`);
    assert.equal(await evaluate(`${query(status)} === live`), true);
    assert.match(await text(status), /Read-only mode/);
    assert.equal(await text(verdict), 'Return to Stage 1');
    assert.equal(await presetValue(), 'compact');
    assert.equal(await evaluate(`${query(select)}.hasAttribute('disabled')`), true);
    assert.equal(await evaluate(`${query(trigger)}.getAttribute('aria-expanded')`), 'false');
    assert.equal(await disabled('Promote Email'), true);
    assert.equal(await disabled('Roll back Email'), true);
    assert.match(await evaluate(`${query(button('Roll back Email'))}.title`), /Read-only mode/);
    await evaluate(`${query(button('Promote Email'))}.click(); ${query(button('Roll back Email'))}.click()`);
    await click(byLabel('Select block intro'));
    assert.deepEqual(await evaluate('calls'), [['select', 'intro']]);

    await evaluate('panel.sync(null); panel.sync(Object.freeze({})); panel.sync()');
    assert.equal(await evaluate(`${query(status)} === live`), true);
    assert.equal(await text(verdict), 'No comparison available.');
    assert.doesNotMatch(await text('[aria-label="Stage readiness"]'), /undefined/);
    await evaluate(`sync(); window.stale = ${query(button('Promote Email'))};
      panel.destroy(); panel.destroy(); sync(); stale.click()`);
    assert.equal(await evaluate('panel.element.isConnected'), false);
    assert.deepEqual(await evaluate('calls'), [['select', 'intro']]);
  });
});
