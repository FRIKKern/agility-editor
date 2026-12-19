// M3 A11Y-1. Prediction: the starter, newsletter and lamp page keep their outline, names, reading order,
// AAA text contrast and keyboard paths in both schemes on /live and in the editable page.
// Chrome prediction: muted and disabled text and outline controls will fall below the default skin's 7:1 and 3:1.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { axProperty, blocksSaid, headingOutline, saysType, saysWords } from '../judge/browser/ax-said.mjs';
import { canvasWalk, placesSaid, settle } from '../judge/browser/canvas-walk.mjs';
import { auditUniversalA11y } from '../src/core/a11y-audit.js';
import { openTab } from '../src/element/chrome-harness.mjs';
import { EDITOR, keyboard, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { richLetterSection } from '../test-support/rich-letter-page.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, freePort, startTestChrome } from './lib/chrome.mjs';
import { SEEN } from './lib/keyboard-journey.mjs';
import { checkContrast, checkRing, corpus, readerOrder } from './lib/m3-accessibility.mjs';

const CANVAS = 'bp-agility [data-slot=agility-canvas]';
const CONTROL = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'slider', 'textbox', 'searchbox',
  'combobox', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'listbox']);

test('the stored newsletter flags its undescribed picture and an empty document cannot pass', () => {
  const issues = (doc) => auditUniversalA11y(doc, { requireH1: true }).issues.map((i) => [i.blockId, i.code]);
  deepEqual(issues(richLetterSection()), [['pic', 'missing-alt']]);
  deepEqual(issues({ blocks: [] }), [[null, 'invalid-blocks'], [null, 'missing-h1']]);
});

async function load(tab, url, ready, width, scheme) {
  const { send, evaluate } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  equal((await send('Page.navigate', { url })).errorText, undefined);
  await until(() => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'
    && (${ready})`).catch(() => false), url, 20000);
  await evaluate('document.fonts.ready');
  await settle(evaluate);
  deepEqual(await evaluate("[innerWidth, matchMedia('(prefers-color-scheme: dark)').matches]"),
    [width, scheme === 'dark']);
  const { nodes } = await send('Accessibility.getFullAXTree');
  const read = nodes.filter((n) => !n.ignored);
  equal(read.filter((n) => n.role.value === 'main').length, 1, url);
  const controls = read.filter((n) => CONTROL.has(n.role.value));
  ok(controls.length > 0, url);
  for (const node of controls) match(node.name?.value ?? '', /\S/, url + ' unnamed ' + node.role.value);
  return { nodes, controls };
}

function checkOutline(nodes, blocks) {
  const outline = headingOutline(nodes);
  ok(outline.ok, 'invalid heading outline ' + JSON.stringify(outline));
  deepEqual(outline.headings, blocks.filter((b) => b.type === 'heading')
    .map((b) => ({ level: b.level, text: b.heading })));
}

async function reader(tab, url, blocks, width, scheme) {
  const { nodes, controls } = await load(tab, url, '!!document.querySelector("main[data-live]")', width, scheme);
  const { evaluate } = tab;
  checkOutline(nodes, blocks);
  const links = blocks.filter((b) => b.type === 'action');
  ok(links.length);
  const images = blocks.filter((b) => ['image', 'figure'].includes(b.type));
  const expected = images.filter((b) => !b.decorative);
  deepEqual(await evaluate(`Array.from(document.images, i => [i.dataset.block, i.getAttribute('alt'),
    i.complete && i.naturalWidth > 0])`), images.map((b) => [b.id, b.decorative ? '' : b.alt, true]));
  const order = await readerOrder(tab, nodes);
  deepEqual(order.ids, blocks.map((b) => b.id), 'AX reading order');
  deepEqual(order.images, expected.map((b) => [b.id, b.alt]));
  deepEqual(order.links, links.map((b) => [b.id, b.label]));
  equal(controls.length, links.length);
  for (const { caption } of images.filter((b) => b.caption)) ok(order.words.includes(caption), caption);
  const audit = auditUniversalA11y({ blocks: order.semantic }, { requireH1: true });
  deepEqual(audit.issues, []);
  const count = await checkContrast(tab, 'main[data-live]');
  const { press } = keyboard(tab);
  for (const { id } of links) {
    await press('Tab');
    equal(await evaluate('document.activeElement.dataset.block'), id, 'reader Tab order');
    deepEqual(await evaluate(SEEN), [true, true, true], id + ' visible focus');
    await checkRing(tab, id);
  }
  // Walk back and forward within the page. Chrome handles the edges differently in each direction.
  for (const { id } of links.slice(0, -1).reverse()) {
    await press('Tab', SHIFT);
    equal(await evaluate('document.activeElement.dataset.block'), id, 'reader Shift+Tab order');
  }
  for (const { id } of links.slice(1)) {
    await press('Tab');
    equal(await evaluate('document.activeElement.dataset.block'), id, 'reader Tab return');
  }
  // Headless Chrome can blur the last link and wrap straight to the first, even on a one-link page.
  await evaluate(`document.activeElement.addEventListener('blur', () => { window.leftLast = true }, { once: true })`);
  await press('Tab');
  ok(await evaluate('window.leftLast'), 'Tab must leave the last link');
  const next = await evaluate('document.activeElement.dataset.block');
  if (next !== undefined) equal(next, links[0].id, 'Tab wraps to the first link');
  return count;
}

async function editor(tab, url, rev, blocks, width, scheme) {
  const ready = `${EDITOR}?.readOnly === false && ${EDITOR}.rev === ${JSON.stringify(rev)}`;
  const { nodes, controls } = await load(tab, url, ready, width, scheme);
  for (const name of ['Check page', 'Publish request', 'Undo']) {
    const button = controls.find((n) => n.role.value === 'button' && n.name.value === name);
    ok(button, name);
    if (name === 'Publish request') equal(axProperty(button, 'disabled'), true);
  }
  const { evaluate } = tab;
  const canvas = nodes.find((n) => !n.ignored && n.role.value === 'group' && n.name.value === 'Canvas');
  ok(canvas, 'named Canvas group');
  // Keep the editor's own headings out of the page outline.
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const subtree = [{ ...canvas, parentId: undefined }];
  for (const node of subtree) for (const id of node.childIds ?? []) subtree.push(byId.get(id));
  checkOutline(subtree, blocks);
  const ids = blocks.map((b) => b.id);
  const { model, order, tabStops } = await canvasWalk(evaluate, CANVAS, ids);
  equal(model, 'roving');
  equal(tabStops, 1);
  const said = await blocksSaid(tab, nodes, CANVAS + ' [data-block-id]');
  deepEqual([...said.keys()], ids);
  for (const block of blocks) {
    const { id, type, items } = block;
    const { name, roledescription } = said.get(id);
    const words = block.label || block.heading || block.alt || block.caption || block.title
      || block.text || items?.[0]?.text || items?.[0];
    ok(saysType(type, name) && saysWords(name, words), id + ' announced as ' + name);
    equal(roledescription, 'block', id);
  }
  const positions = placesSaid(said, order, await evaluate(EDITOR + '.selected'));
  deepEqual(positions.filter((p) => !p.ok), []);
  const count = await checkContrast(tab, CANVAS);
  const { press } = keyboard(tab);
  const focused = () => evaluate('document.activeElement.dataset.blockId');
  for (let i = 0; i < 40 && !(await focused()); i++) await press('Tab');
  equal(await focused(), order[0], 'Tab enters the canvas');
  for (const id of order) {
    if (id !== order[0]) await press('ArrowDown');
    equal(await focused(), id, 'canvas arrow order');
    await checkRing(tab, id);
    if (id === 'img') {
      await press('F2', SHIFT);
      const ax = await tab.send('Accessibility.getFullAXTree');
      const slider = ax.nodes.find((n) => n.role.value === 'slider' && axProperty(n, 'focused'));
      match(slider?.name?.value ?? '', /width/i, 'named width slider');
      await press('Escape');
      equal(await focused(), id, 'Escape returns from resize');
    }
  }
  await press('Tab');
  ok(await evaluate(`document.activeElement !== document.body &&
    !document.activeElement.closest('[data-slot=agility-canvas]')`), 'Tab exits the canvas');
  await press('Tab', SHIFT);
  equal(await focused(), order.at(-1), 'Shift+Tab returns');
  return count;
}

test('A11Y-1 on the published reader and editor', { timeout: 240000 }, async (t) => {
  ok(findChrome(), 'A11Y-1 requires Chrome');
  const sections = corpus();
  deepEqual(sections.map((s) => [s.blocks[0]?.id, s.blocks.length]), [['h1', 4], ['head', 18], ['p-title', 11]]);
  const looks = [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']];
  const server = await startDevServer(0);
  t.after(() => server.close());
  const port = await freePort();
  ok(await startTestChrome(t, port), 'Chrome started');
  const { origin } = new URL(server.url);
  const failures = [];
  let readings = 0;
  for (const section of sections) {
    const saved = await fetch(origin + '/api/draft', { method: 'PUT', body: JSON.stringify({ section }) });
    equal(saved.status, 200);
    const { rev } = await saved.json();
    const live = origin + '/live?rev=' + encodeURIComponent(rev);
    equal((await fetch(live)).headers.get('etag'), '"' + rev + '"');
    for (const [width, scheme] of looks) {
      for (const surface of ['reader', 'editor']) {
        const at = [section.blocks[0].id, width, scheme, surface].join(' ');
        const tab = await openTab(port);
        try {
          const samples = surface === 'reader' ? await reader(tab, live, section.blocks, width, scheme)
            : await editor(tab, server.url, rev, section.blocks, width, scheme);
          ok(samples >= section.blocks.length, 'missing text samples');
          readings++;
          t.diagnostic(`${at}: ${section.blocks.length} blocks, ${samples} text samples`);
        } catch (error) {
          failures.push(at + ': ' + error.message);
        } finally { await tab.close(); }
      }
    }
  }
  deepEqual(failures, []);
  equal(readings, 24, 'three pages × two widths × two schemes × reader and editor');
});
