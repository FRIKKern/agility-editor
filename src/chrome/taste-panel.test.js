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
const trigger = '[data-slot=select-trigger]';
const select = 'ui-select';
const status = '[data-slot=agility-taste-status][role=status][aria-live=polite]';
const summary = '[data-slot=agility-readiness-summary]';
const hint = 'ui-field > ui-field-description[data-slot=field-description]';
const verdict = '[data-slot=agility-taste-verdict]';
const issues = 'ul';
const button = (name) => {
  const label = `[aria-label=${JSON.stringify(name)}]`;
  return `ui-button${label} [data-slot=button]${label}`;
};
const promote = (surface) => button(`Promote ${surface}`);
const rollback = (surface) => button(`Roll back ${surface} to saved baseline`);
const selectBlock = button('Select Introduction');
const blocked = 'All three surfaces need a saved baseline and passing checks before promotion.';
const readOnly = 'Read-only mode. Layout presets, promotion, and rollback are unavailable.';
const baseline = 'A saved baseline is required to apply a layout preset.';

const section = { blocks: [{ id: 'intro', label: 'Introduction', blocks: [{ id: 'nested' }] }] };
const checkpoint = { stage: 1, surface: 'mail', blocks: section.blocks };
const pass = { ok: true, issues: [] };
const evidence = Object.fromEntries(['web', 'mail', 'tui'].map((key) => [key, {
  checkpoint: { digest: `digest-${key}`, revision: 'rev-1' },
  checks: { parity: pass, accessibility: pass, bindings: pass },
}]));
const fullState = { section, surface: 'mail', checkpoint, evidence, preset: 'editorial' };

async function servePanel(/** @type {import('node:test').TestContext} */ t) {
  const server = createServer(async (req, res) => {
    if (!/^\/src\/(?:chrome|core|geometry|model|ops)\/(?:[\w-]+\/)*[\w-]+\.js$/.test(req.url)) {
      return res.writeHead(404).end();
    }
    const file = await readFile(new URL(`../..${req.url}`, import.meta.url)).catch(() => null);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }).end(file);
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return `http://127.0.0.1:${port}/src/chrome/taste-panel.js`;
}

test('BarkUI layout preview and readiness panel', { skip }, async (t) => {
  const { click, evaluate, send } = await openChrome(t, ['button', 'select']);
  const imports = { 'taste-panel': await servePanel(t) };
  await evaluate(`(async () => {
    const map = document.createElement('script');
    map.type = 'importmap';
    map.textContent = JSON.stringify(${JSON.stringify({ imports })});
    document.head.append(map);
    const { createTastePanel } = await import('taste-panel');
    await customElements.whenDefined('ui-select');
    window.find = (selector) => panel.element.querySelector(selector);
    window.freeze = (value) => {
      if (value && typeof value === 'object') Object.values(value).forEach(freeze);
      return Object.freeze(value);
    };
    window.fixture = freeze(${JSON.stringify(fullState)});
    window.sync = (state = {}) => panel.sync(window.current = freeze({ ...fixture, ...state }));
    window.mount = (state) => {
      window.panel?.destroy();
      window.calls = [];
      const record = (kind, ...args) => {
        calls.push([kind, ...args]);
        panel.sync(current);
      };
      window.panel = createTastePanel(document, {
        onApplyPreset: (result) => {
          window.current = { ...current, preset: result.candidate.recipe.name };
          record('apply', result);
        },
        onPromote: (...args) => record('promote', ...args),
        onRollback: (...args) => record('rollback', ...args),
        onSelectBlock: (id) => calls.push(['select', id]),
      });
      document.querySelector('main').append(panel.element);
      sync(state);
    };
    window.finding = { comparisons: [{ issues: [{ blockId: 'intro' }] }] };
  })()`);

  const query = (selector) => `find(${JSON.stringify(selector)})`;
  const prop = (selector, key) => evaluate(`${query(selector)}.${key}`);
  const expectText = async (selector, expected) => assert.equal(await prop(selector, 'textContent.trim()'), expected);
  const disabled = (selector) => prop(selector, "hasAttribute('data-disabled')");
  const value = () => prop(select, 'value');

  await t.test('names landmarks and announces presets through immediate sync', async () => {
    await evaluate('mount()');
    await expectText(hint, 'Applies to Email.');
    await expectText(summary, 'All surfaces are ready for promotion.');
    const { nodes } = await send('Accessibility.getFullAXTree');
    const names = nodes.map(({ role, name }) => `${role?.value} ${name?.value}`);
    for (const name of ['combobox Layout preset', 'region Layout preview and readiness', 'table Surface readiness',
      'region Layout comparison', 'heading Layout comparison', 'columnheader Actions']) {
      assert.ok(names.includes(name), name);
    }
    await click(trigger);
    await click(`${select} ui-select-item[value="feature"]`);
    assert.deepEqual(await evaluate('calls'), [['apply', applyTastePreset(checkpoint, 'feature', 'email')]]);
    assert.equal(await value(), 'feature');
    await expectText(status, 'Feature preset prepared for Email.');
    await evaluate('sync({ checkpoint: null })');
    await expectText(hint, baseline);
    await evaluate("sync({ surface: 'unsupported' })");
    await expectText(hint, 'Select Web, Email, or Terminal to choose a layout preset.');
  });

  await t.test('labels actions, gates promotion and announces both stage requests', async () => {
    await evaluate('mount()');
    for (const name of ['Web', 'Email', 'Terminal']) {
      assert.equal(await prop(promote(name), 'title'), `Promote ${name} preview`);
      assert.equal(await prop(rollback(name), 'title'), `Roll back ${name} to saved baseline`);
    }
    await click(promote('Email'));
    await expectText(status, 'Promotion requested for Email.');
    await evaluate(`sync({ evidence: { web: fixture.evidence.web, mail: { ...fixture.evidence.mail,
      checks: { ...fixture.evidence.mail.checks, accessibility: { ok: false, issues: [] } } } } })`);
    await expectText('tr[data-surface=email] td:nth-child(3)', 'Blocked');
    await expectText(summary, blocked);
    for (const name of ['Web', 'Email', 'Terminal']) assert.equal(await disabled(promote(name)), true);
    assert.equal(await prop(promote('Email'), 'title'), blocked);
    assert.equal(await prop(rollback('Terminal'), 'title'), 'No saved baseline is available for Terminal.');
    await evaluate(`${query(promote('Web'))}.click(); ${query(rollback('Terminal'))}.click()`);
    await click(rollback('Email'));
    await expectText(status, 'Rollback requested for Email.');
    assert.deepEqual(await evaluate('calls'), [
      ['promote', 'email'], ['rollback', 'email', planStageRollback(buildStageMatrix(evidence), 'email')],
    ]);
  });

  await t.test('names block selection in comparison findings', async () => {
    await evaluate(`(() => {
      const box = { x: 0, y: 0, w: 10, h: 10, content_w: 8, content_h: 8 };
      const shot = { width: 100, height: 100, blocks: [{ id: 'intro', box },
        { id: 'nested', box: { ...box, y: 20 } }] };
      window.web = { sheet: shot, wide: shot, compact: shot };
      mount({ web, projections: web });
    })()`);
    await expectText(verdict, 'Preview ready');
    await evaluate(`sync({ web, projections: { ...web, wide: { ...web.wide, width: 150 } } })`);
    await expectText(verdict, 'Needs refinement');
    await evaluate('window.projections = { ...web, sheet: { ...web.sheet, blocks: [] } }; sync({ web, projections })');
    await expectText(verdict, 'Return to saved baseline');
    assert.equal(await prop(issues, "querySelectorAll('ui-button').length"), 1);
    await expectText(selectBlock, 'Select block');
    assert.equal(await prop(selectBlock, 'title'), 'Select Introduction');
    await expectText('li:has(ui-button) > span', 'Email sheet · Missing block (Preview · Introduction)');
    await click(selectBlock);
    await evaluate(`const old = ${query(selectBlock)};
      sync({ section: { blocks: [{ id: 'intro', type: 'heading' }] }, web, projections }); old.click()`);
    assert.equal(await prop(button('Select Heading'), 'title'), 'Select Heading');
    assert.deepEqual(await evaluate('calls'), [['select', 'intro']]);
  });

  await t.test('keeps issues inspectable in read-only mode', async () => {
    await evaluate('mount()');
    await click(trigger);
    assert.equal(await prop(trigger, "getAttribute('aria-expanded')"), 'true');
    await evaluate("sync({ readOnly: true, preset: 'compact', comparison: finding })");
    await expectText(summary, readOnly);
    await expectText(hint, readOnly);
    assert.equal(await prop(select, "hasAttribute('disabled')"), true);
    assert.equal(await prop(trigger, "getAttribute('aria-expanded')"), 'false');
    for (const action of [promote('Email'), rollback('Email')]) {
      assert.equal(await disabled(action), true);
      assert.equal(await prop(action, 'title'), readOnly);
      await evaluate(`${query(action)}.click()`);
    }
    await click(selectBlock);
    assert.deepEqual(await evaluate('calls'), [['select', 'intro']]);
    await evaluate('panel.sync(null)');
    await expectText(verdict, 'No layout comparison available yet.');
  });

  await t.test('describes known findings in plain English', async () => {
    const descriptions = {
      'flourish-obscures-content': 'Decorative detail covers content',
      'bound-flourish': 'Decorative detail cannot be bound',
      'invalid-flourish': 'Decorative detail could not be read',
      'changed-order': 'Reading order changed',
      'invalid-block-id': 'Missing block identifier',
      'invalid-content-box': 'Unreadable content bounds',
      'incomplete-snapshot': 'Preview capture incomplete',
      'clipped-content': 'Clipped content',
    };
    await evaluate(`mount({ comparison: { decision: 'refine-stage-2', comparisons: [{
      decision: 'refine-stage-2', focalHierarchy: { preserved: false },
      issues: ${JSON.stringify(Object.keys(descriptions).map((code) => ({ code, side: 'projection' })))},
    }] } })`);
    const labels = await evaluate("Array.from(find('ul').querySelectorAll('li > span'), (span) => span.textContent)");
    assert.deepEqual(labels, [
      ...Object.values(descriptions).map((label) => `${label} (Preview)`),
      'Visual hierarchy changed']);
  });

  await t.test('ignores detached button slots', async () => {
    for (const action of [promote('Email'), rollback('Email'), selectBlock]) {
      for (const detach of ['slot.remove()', 'slot.parentElement.remove()', 'panel.element.remove()',
        'panel.destroy(); panel.destroy(); sync()', ...(action === selectBlock ? ["slot.closest('li').remove()",
          "document.body.append(slot.closest('ul'))"] : [])]) {
        const calls = await evaluate(`(() => {
          mount({ comparison: finding });
          const slot = ${query(action)};
          ${detach}; slot.click();
          return calls;
        })()`);
        assert.deepEqual(calls, [], `${action} after ${detach}`);
      }
    }
  });

  await t.test('drops queued changes on removal', async () => {
    for (const detach of ['', 'control.remove()', 'panel.element.remove()', 'panel.destroy()',
      'document.body.append(control)']) {
      await evaluate(`(() => {
        mount();
        const control = ${query(select)};
        control.dispatchEvent(new CustomEvent('valuechange'));
        control.value = 'feature';
        ${detach};
      })()`);
      assert.equal(await evaluate('calls.length'), detach ? 0 : 1, detach);
    }
  });
});
