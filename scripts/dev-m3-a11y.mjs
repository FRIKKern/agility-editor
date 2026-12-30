// M3 A11Y-1. Prediction: the starter, newsletter, lamp and RSVP pages keep their outline, names,
// reading order, AAA text contrast and keyboard paths in both schemes on /live and in the editable page.
// Chrome prediction: muted and disabled text and outline controls will fall below the default skin's 7:1 and 3:1.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { axProperty, blocksSaid, headingOutline, saysType, saysWords } from '../judge/browser/ax-said.mjs';
import { canvasWalk, placesSaid, settle } from '../judge/browser/canvas-walk.mjs';
import { auditUniversalA11y } from '../src/core/a11y-audit.js';
import { openTab } from '../test-support/details.mjs';
import { EDITOR, keyboard, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, freePort, startTestChrome } from './lib/chrome.mjs';
import { readerStop, enterCanvas, finishChrome, inspectBlock, inventory, named,
  conflict, inlineHeading, widthSlider } from './lib/m3-controls.mjs';
import { readPaint, ring } from './lib/m3-paint.mjs';
import { compact, corpus, grade, headingEdits, keyOf, law, readerOrder, summary, saveReadings, walkReadings }
  from './lib/m3-accessibility.mjs';

const CANVAS = 'bp-agility [data-slot=agility-canvas]';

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
  equal(await evaluate('document.documentElement.dataset.skin'), 'neutral');
  const { nodes } = await send('Accessibility.getFullAXTree');
  const read = nodes.filter((n) => !n.ignored);
  equal(read.filter((n) => n.role.value === 'main').length, 1, url);
  return { nodes, controls: named(read) };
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
  const stops = blocks.filter((b) => b.type === 'action' || b.type === 'form');
  equal(controls.length, stops.length);
  for (const { caption } of images.filter((b) => b.caption)) ok(order.words.includes(caption), caption);
  const audit = auditUniversalA11y({ blocks: order.semantic }, { requireH1: true });
  deepEqual(audit.issues, []);
  const row = { ...inventory(controls), ...await readPaint(tab, 'main[data-live]') };
  const levels = headingOutline(nodes).headings.map((h) => h.level);
  const { press } = keyboard(tab);
  const stop = "document.activeElement.closest('[data-block]')?.dataset.block";
  for (const block of stops) {
    await press('Tab');
    await readerStop(tab, row, block);
  }
  // Walk back and forward within the page. Chrome handles the edges differently in each direction.
  for (const { id } of stops.slice(0, -1).reverse()) {
    await press('Tab', SHIFT);
    equal(await evaluate(stop), id, 'reader Shift+Tab order');
  }
  for (const { id } of stops.slice(1)) {
    await press('Tab');
    equal(await evaluate(stop), id, 'reader Tab return');
  }
  // Headless Chrome can blur the last stop and wrap straight to the first, even on a one-link page.
  await evaluate(`document.activeElement.addEventListener('blur', () => { window.leftLast = true }, { once: true })`);
  await press('Tab');
  ok(await evaluate('window.leftLast'), 'Tab must leave the last stop');
  const next = await evaluate(stop);
  if (next !== undefined) equal(next, links[0].id, 'Tab wraps to the first link');
  return { ...row, levels, alt: await evaluate('Array.from(document.images, i => i.getAttribute("alt"))') };
}

async function editor(tab, url, rev, blocks, width, scheme) {
  const ready = `${EDITOR}?.readOnly === false && ${EDITOR}.rev === ${JSON.stringify(rev)}`;
  const { nodes, controls } = await load(tab, url, ready, width, scheme);
  for (const name of ['Check page', 'Publish request', 'Undo']) {
    const button = controls.find((n) => n.role.value === 'button' && n.name.value === name);
    // In little room Publish request comes, and is operated, once the check has passed.
    equal(!button, width < 1000 && name === 'Publish request', name);
    if (button && name === 'Publish request') equal(axProperty(button, 'disabled'), true);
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
  const chrome = controls.filter((n) => !subtree.includes(n));
  const row = { ...inventory(chrome), ...await readPaint(tab, 'body') };
  const alt = await evaluate('Array.from(document.images, i => i.getAttribute("alt"))');
  deepEqual(alt, blocks.filter((b) => ['image', 'figure'].includes(b.type)).map((b) => b.decorative ? '' : b.alt));
  const { press } = keyboard(tab);
  const focused = () => evaluate('document.activeElement.dataset.blockId');
  await enterCanvas(tab, row);
  equal(await focused(), order[0], 'Tab enters the canvas');
  for (const id of order) {
    if (id !== order[0]) await press('ArrowDown');
    equal(await focused(), id, 'canvas arrow order');
    await settle(evaluate);
    row.focus = Math.min(row.focus, await ring(tab, id));
    const selected = await readPaint(tab, 'body');
    if (blocks.find((b) => b.id === id).binding) {
      ok(selected.bound, 'missing bound inspector value');
      row.bound = selected.bound;
    }
    row.samples += selected.samples;
    row.text = Math.min(row.text, selected.text);
    row.boundary = Math.min(row.boundary, selected.boundary);
    if (id === 'h1') await inlineHeading(tab, row);
    await inspectBlock(tab, row);
    equal(await focused(), id, 'inspector returns to ' + id);
    const resize = await evaluate("!!document.activeElement.querySelector('[role=slider]')");
    if (id === 'img') ok(resize, 'starter figure width');
    if (resize) await widthSlider(tab, row, id);
  }
  await press('Tab');
  ok(await evaluate(`document.activeElement !== document.body &&
    !document.activeElement.closest('[data-slot=agility-canvas]')`), 'Tab exits the canvas');
  await press('Tab', SHIFT);
  equal(await focused(), order.at(-1), 'Shift+Tab returns');
  await press('Tab');
  if (ids.includes('h1')) headingEdits(row);
  await finishChrome(tab, row);
  return { ...row, alt };
}

// One page's four views stay together, so that grade sees a complete recording.
export function checkPage(key) {
  test('A11Y-1 on the published reader and editor, ' + key, { timeout: 480000 }, t => measure(t, key));
}

/** The newsletter, lamp and RSVP pages as a reader meets them on /live: outline, names, reading order, contrast and Tab.
 * They hold the kinds of block the starter lacks. The editor around them is the starter's, walked above. */
export function checkReaders() {
  test('A11Y-1 on the published newsletter, lamp and RSVP pages', { timeout: 240000 }, async (t) => {
    ok(findChrome(), 'A11Y-1 requires Chrome');
    const port = await freePort();
    const server = await startDevServer(0);
    t.after(() => server.close());
    ok(await startTestChrome(t, port), 'Chrome started');
    const { origin } = new URL(server.url);
    const pages = corpus().slice(1);
    deepEqual(pages.map((s) => keyOf(s.blocks)), ['head', 'p-title', 'rsvp']);
    for (const section of pages) {
      const { blocks } = section, key = keyOf(blocks);
      const saved = await fetch(origin + '/api/draft', { method: 'PUT',
        body: JSON.stringify({ section, fields: key === 'rsvp' ? summary : [] }) });
      equal(saved.status, 200);
      const live = origin + '/live?rev=' + encodeURIComponent((await saved.json()).rev);
      for (const [width, scheme] of /** @type {const} */ ([[390, 'dark'], [1280, 'light']])) {
        const tab = { ...await openTab(port), port };
        try {
          const row = await reader(tab, live, blocks, width, scheme);
          ok(row.samples >= blocks.length, `${key} ${width} ${scheme}: missing text samples`);
        } finally { await tab.close(); }
      }
    }
  });
}

async function measure(t, key) {
  ok(findChrome(), 'A11Y-1 requires Chrome');
  const sections = corpus();
  deepEqual(sections.map((s) => [keyOf(s.blocks), s.blocks.length]),
    [['h1', 4], ['head', 18], ['p-title', 11], ['rsvp', 5]]);
  const looks = [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']];
  const port = await freePort();
  const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
  t.after(() => server.close());
  ok(await startTestChrome(t, port), 'Chrome started');
  const { origin } = new URL(server.url);
  const failures = [];
  let readings = 0;
  const section = sections.find(s => keyOf(s.blocks) === key);
  ok(section, 'missing A11Y-1 page ' + key);
  const fields = key === 'rsvp' ? summary : [];
  const record = { key, page: section.blocks[0].heading, blocks: section.blocks.map((b) => b.id), views: [] };
  for (const [width, scheme] of looks) {
    const saved = await fetch(origin + '/api/draft', { method: 'PUT', body: JSON.stringify({ section, fields }) });
    equal(saved.status, 200);
    const { rev } = await saved.json();
    const live = origin + '/live?rev=' + encodeURIComponent(rev);
    equal((await fetch(live)).headers.get('etag'), '"' + rev + '"');
    const view = { look: width + ' ' + scheme };
    record.views.push(view);
    for (const surface of ['reader', 'editor']) {
      const at = [key, width, scheme, surface].join(' ');
      const tab = { ...await openTab(port), port };
      try {
        const row = surface === 'reader' ? await reader(tab, live, section.blocks, width, scheme)
          : await editor(tab, server.url, rev, section.blocks, width, scheme);
        if (key === 'h1' && surface === 'editor') {
          const news = await conflict(tab, row, origin, width, scheme, reader);
          Object.assign(view, { news });
          t.diagnostic(at + ' ' + saveReadings(row, news));
        }
        if (surface === 'editor') t.diagnostic(at + ' ' + walkReadings(key, row));
        view[surface] = row;
        ok(row.samples >= section.blocks.length, 'missing text samples');
        readings++;
        const edits = row.inlineFocus ? `, error ${row.validation}, inline focus ${row.inlineFocus}` : '';
        t.diagnostic(`${at}: ${row.samples} text runs, ${row.operated.length} controls operated, `
          + `text ${row.text}, boundary ${row.boundary}, focus ${row.focus}${edits}`);
      } catch (error) {
        console.error(at, error.stack);
        failures.push(at + ': ' + error.message);
      } finally { await tab.close(); }
    }
  }
  if (record.views.every((v) => v.reader && v.editor)) {
    failures.push(...grade(record));
    if (process.env.AGILITY_A11Y_RECORD) console.log(JSON.stringify(compact(record)));
  }
  equal(failures.length, law.threshold.defects, failures.join('\n'));
  equal(readings, 8, key + ' at two widths × two schemes × reader and editor');
}
