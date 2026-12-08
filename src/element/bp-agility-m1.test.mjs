import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from './chrome-harness.mjs';

const CANVAS = '[data-slot="agility-canvas"]';
const ACTION = 'a[data-slot="agility-action"]';
const HERO = '[data-block-id="h1"]';
const FRAME = 'ui-segmented-control[aria-label="Frame"]';
const frameItem = (value) => `${FRAME} ui-segmented-control-item[value="${value}"]`;
const button = (label) => `ui-button[aria-label="${label}"] [data-slot="button"]`;
const undo = button('Undo'), redo = button('Redo'), publish = button('Publish request');

function signal(/** @type {number} */ pid, /** @type {NodeJS.Signals | 0} */ sig) {
  try { process.kill(pid, sig); return true; } catch (err) {
    if (err.code !== 'ESRCH') throw err;
    return false;
  }
}

function stopChrome(/** @type {number} */ pid, /** @type {'SIGTERM' | 'SIGKILL'} */ sig) {
  try { if (signal(-pid, sig)) return; } catch (err) {
    if (err.code !== 'EPERM') throw err;
  }
  signal(pid, sig);
}

test('M1 editor in headless Chrome', { skip: !findChrome() }, async (t) => {
  const port = 19000 + (process.pid % 1500);
  assert.equal(await chromeUp(port), false, `CDP port ${port} is already in use`);
  let pid, server, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try {
        if (pid) {
          stopChrome(pid, 'SIGTERM');
          for (let i = 0; i < 50 && signal(pid, 0); i++) await pause(50);
          if (signal(pid, 0)) stopChrome(pid, 'SIGKILL');
        }
      } finally {
        try { rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 }); }
        finally { await server?.close(); }
      }
    }
  });
  pid = await startChrome(port);
  assert.ok(pid);
  server = await startServer();
  tab = await openTab(port);
  await tab.send('Emulation.setDeviceMetricsOverride',
    { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await tab.send('Page.navigate', { url: server.url });
  const evaluate = tab.evaluate;
  await evaluate(`(async () => {
    await Promise.all(['bp-agility', 'ui-button', 'ui-segmented-control'].map(tag => customElements.whenDefined(tag)));
    window.createM1Page = (await import('/src/model/m1-page.js')).createM1Page;
    window.q = (s) => document.querySelector(s);
    window.bundleFor = ({ docId, rev }) => ({ doc_id: docId, rev: Number(rev), status: 'pass',
      judge_version: 'test', judged_at: '2026-12-08T00:00:00Z', laws: [], boxes: {}, outline: [],
      reading_order: [], contrast: [], stress: [], diffs: [] });
    window.mount = () => {
      window.el = document.createElement('bp-agility');
      window.events = { proof: [], 'publish-request': [], ops: [] };
      for (const [name, list] of Object.entries(events)) {
        el.addEventListener('bp-agility:' + name, ({ detail }) => list.push(detail));
      }
      el.section = createM1Page();
      q('#mount').replaceChildren(el);
    };
  })()`);
  const q = (selector) => `q(${JSON.stringify(selector)})`;
  const disabled = (selector) => evaluate(`${q(selector)}.hasAttribute('data-disabled')`);

  await t.test('renders M1 in reading order, suppresses action navigation, and marks the active section', async () => {
    await evaluate('mount()');
    const blocks = await evaluate(`[...q('${CANVAS}[data-section="s1"]').children].map(block => {
      const content = block.firstElementChild;
      return [block.dataset.blockId, block.getAttribute('aria-label'), block.getAttribute('role'), content.tagName];
    })`);
    assert.deepEqual(blocks, [
      ['h1', 'Hero', 'group', 'H1'],
      ['p1', 'Start with a shape. See how it fits on a wide or compact page.', 'group', 'P'],
      ['img', 'Figure', 'group', 'FIGURE'],
      ['a1', 'Return to the top', 'group', 'A'],
    ]);
    assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Welcome');
    assert.deepEqual(await evaluate(`[${q(ACTION)}.textContent, ${q(ACTION)}.getAttribute('href')]`),
      ['Return to the top', '#s1']);
    await evaluate('el.readOnly = true');
    await tab.click(ACTION);
    assert.deepEqual(await evaluate('[location.hash, el.selected]'), ['', ['a1']]);
    assert.deepEqual(await evaluate(`['/page', 'https://example.test/', '//example.test', 'javascript:void(0)']
      .map(href => {
        const section = createM1Page();
        section.blocks.find(block => block.type === 'action').href = href;
        el.section = section;
        return ${q(ACTION)}.getAttribute('href');
      })`), ['/page', 'https://example.test/', '#', '#']);
    await evaluate('el.section = null');
    assert.equal(await evaluate(`${q(CANVAS)}.hasAttribute('data-section')`), false);
  });

  await t.test('Shift-click adds a block and a keyboard move of both blocks takes one Undo', async () => {
    await evaluate('mount()');
    await tab.click(HERO);
    const { x, y } = await evaluate(`(() => {
      const r = q('[data-block-id="p1"]').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await tab.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers: 8 });
    }
    assert.deepEqual(await evaluate('el.selected'), ['h1', 'p1']);
    await tab.key(' ', 'Space');
    await tab.key('ArrowRight');
    await tab.key('ArrowDown');
    await tab.key('Enter');
    assert.deepEqual(await evaluate('events.ops.map(({ ops }) => ops.map(({ id, area }) => [id, area]))'), [
      [['h1', [2, 3, 5, 13]], ['p1', [5, 3, 8, 13]]],
    ]);
    await tab.click(undo);
    assert.deepEqual(await evaluate('el.section'), await evaluate('createM1Page()'));
    assert.deepEqual(await evaluate('el.selected'), ['h1', 'p1']);
    assert.equal(await disabled(undo), true);
  });

  await t.test('drags Hero, uses Undo and Redo, and switches frames by pointer', async () => {
    await evaluate('mount()');
    assert.equal(await disabled(undo), true);
    assert.equal(await disabled(redo), true);
    const { x, y, pitch } = await evaluate(`(() => {
      const rect = ${q(HERO)}.getBoundingClientRect(), css = getComputedStyle(${q(CANVAS)});
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2,
        pitch: parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap) };
    })()`);
    const mouse = (type, dx, buttons) => tab.send('Input.dispatchMouseEvent', {
      type, x: x + dx, y, buttons, button: 'left', clickCount: 1,
    });
    await mouse('mousePressed', 0, 1);
    await mouse('mouseMoved', pitch, 1);
    await mouse('mouseReleased', pitch, 0);
    const wideArea = () => evaluate('el.section.layout.frames.wide.places.h1.area');
    assert.deepEqual(await wideArea(), [1, 3, 4, 13]);
    assert.equal(await disabled(undo), false);
    await tab.click(undo);
    assert.deepEqual(await wideArea(), [1, 2, 4, 12]);
    assert.equal(await disabled(undo), true);
    assert.equal(await disabled(redo), false);
    assert.equal(await evaluate('el.canRedo()'), true);
    assert.match(await evaluate(`${q(redo)}.title`), /^Redo .+/);
    assert.equal(await evaluate(`${q(redo)}.title`), await evaluate('el.redoTitle()'));
    await tab.click(redo);
    assert.deepEqual(await wideArea(), [1, 3, 4, 13]);
    assert.equal(await disabled(redo), true);
    assert.equal(await evaluate(`${q(CANVAS)}.dataset.frame`), 'wide');
    for (const frame of ['compact', 'wide']) {
      await tab.click(frameItem(frame));
      assert.equal(await evaluate(`${q(frameItem(frame))}.hasAttribute('data-checked')`), true);
      assert.equal(await evaluate(`${q(CANVAS)}.dataset.frame`), frame);
    }
    assert.equal(await evaluate('events.ops.length'), 3);
  });

  await t.test('checks proof before requesting publish and invalidates it on content edits and history', async () => {
    await evaluate(`mount();
      el.docId = 'page';
      el.setAttribute('dataset', 'draft');
      el.accept = (ops, rev) => ({ rev: String(Number(rev) + 1) });
      el.proofProvider = async (scope) => bundleFor(scope);
    `);
    assert.equal(await disabled(publish), true);
    const bundle = await evaluate('el.proof()');
    assert.deepEqual(await evaluate('events.proof'), [{ bundle }]);
    assert.deepEqual(await evaluate('el.proofBundle'), bundle);
    assert.equal(await evaluate('el.isProofClean()'), true);
    assert.equal(await disabled(publish), false);
    await tab.click(publish);
    assert.deepEqual(await evaluate('events["publish-request"]'),
      [{ docId: 'page', dataset: 'draft', rev: '0', bundle }]);

    await evaluate('el.readOnly = true');
    assert.equal(await disabled(publish), true);
    await tab.click(publish);
    assert.equal(await evaluate('events["publish-request"].length'), 1);
    await evaluate('el.readOnly = false');
    const patch = { op: 'patch-block', id: 'h1', patch: { heading: 'Hello' } };
    assert.equal(await evaluate(`el.apply(${JSON.stringify(patch)})`), true);
    assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Hello');
    assert.deepEqual(await evaluate('events.ops'), [{ ops: [{ ...patch, section: 's1', ifRev: '0' }], rev: '1' }]);
    assert.equal(await evaluate('el.proofBundle'), null);
    assert.equal(await disabled(publish), true);
    await evaluate(`el.proofProvider = (scope) => ({ ...bundleFor(scope), rev: 0 });
      el.proof()`);
    assert.equal(await disabled(publish), true);
    await evaluate(`el.proofProvider = (scope) => ({ ...bundleFor(scope), status: 'fail' });
      el.proof()`);
    assert.equal(await disabled(publish), true);
    await evaluate("el.setProof(bundleFor({ docId: el.docId, rev: el.rev }))");
    assert.equal(await disabled(publish), false);
    await tab.click(undo);
    assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Welcome');
    assert.equal(await disabled(publish), true);
    await evaluate("el.setProof(bundleFor({ docId: el.docId, rev: el.rev }))");
    await tab.click(redo);
    assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Hello');
    assert.equal(await disabled(publish), true);
  });

  await t.test('discards a proof that resolves after rebinding at the same revision', async () => {
    await evaluate(`mount();
      el.proofProvider = (scope) => new Promise(resolve => {
        window.finishProof = () => resolve(bundleFor(scope));
      });
      window.pendingProof = el.proof();
      el.docId = 'other-page';
      finishProof();
      pendingProof;
    `);
    assert.equal(await evaluate('el.proofBundle'), null);
    assert.deepEqual(await evaluate('events.proof'), []);
    assert.equal(await disabled(publish), true);
    await evaluate("el.setProof(bundleFor({ docId: el.docId, rev: el.rev }))");
    assert.equal(await disabled(publish), false);
    await evaluate('el.section = createM1Page()');
    assert.equal(await evaluate('el.proofBundle'), null);
    assert.equal(await disabled(publish), true);
  });
});
