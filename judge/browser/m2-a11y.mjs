import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { chromeUp, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from '../../src/element/chrome-harness.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { contrastRatio, hexColour } from '../judge.mjs';
import { axProperty, blocksSaid, headingOutline, namesAudit, saysWords } from './ax-said.mjs';
import { canvasModel, positions, press, walkPlan } from './canvas-walk.mjs';
import { rgbHex } from './measure.mjs';

/** @typedef {Awaited<ReturnType<typeof openTab>>} Tab */
/** @typedef {ReturnType<typeof createM1Page>} Section */
/** @typedef {import('./ax-said.mjs').AXNode} AXNode */

const CANVAS = 'bp-agility [data-slot="agility-canvas"]';
const BLOCK = `${CANVAS} [data-slot="agility-block"]`;
const RADIO = 'ui-segmented-control-item[data-slot="segmented-control-item"]';
// The frame control is found by its frames' values, so its words are the chrome's to choose.
const FRAME = `bp-agility ui-segmented-control[data-slot="segmented-control"]${
  ['wide', 'compact'].map((v) => `:has(> ${RADIO}[value="${v}"])`).join('')}`;
const BUTTON = 'bp-agility ui-button [data-slot="button"]';
const EXIT = 'after-editor';

/** @param {Tab} tab @returns {Promise<AXNode[]>} */
async function axTree(tab) {
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  return nodes;
}

/** @param {Tab} tab @param {AXNode[]} nodes @param {string} model */
async function checkParts(tab, nodes, model) {
  const { root } = await tab.send('DOM.getDocument');
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const byBackendId = new Map(nodes.filter((n) => !n.ignored).map((n) => [n.backendDOMNodeId, n]));
  const checks = [];
  const matched = new Map();
  /** A block, or a part named from it, is found by its words (ax-said.mjs), and only when one alone says them.
   * A null name takes any name that is not blank; the part is then kept under `as` and reported by what it said.
   * @param {string} selector @param {string} role @param {string | null} name
   * @param {{ within?: string, state?: [string, unknown], words?: boolean, as?: string }} options */
  async function check(selector, role, name, { within, state, words, as } = {}) {
    const { nodeIds } = await tab.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    const candidates = await Promise.all(nodeIds.map(async (nodeId) => {
      const { node } = await tab.send('DOM.describeNode', { nodeId });
      return byBackendId.get(node.backendNodeId);
    }));
    const found = candidates.filter((n) => n?.role?.value === role && (name === null
      ? Boolean(n.name?.value?.trim()) : words ? saysWords(n.name?.value, name) : n.name?.value === name));
    const node = words && found.length > 1 ? undefined : found[0];
    matched.set(as ?? name, node);
    let parent = byId.get(node?.parentId);
    const ancestor = matched.get(within);
    while (parent && parent !== ancestor) parent = byId.get(parent.parentId);
    const actual = state && axProperty(node, state[0]);
    const ok = Boolean(node && (!within || parent) && (!state || actual === state[1]));
    const said = node?.name?.value;
    checks.push({ role, name: name ?? said, said, within, state: state?.[0], expected: state?.[1], actual, ok });
  }
  await check(FRAME, 'radiogroup', null, { as: 'frame' });
  await check(`${FRAME} ${RADIO}`, 'radio', 'Wide', { within: 'frame', state: ['checked', 'true'] });
  await check(`${FRAME} ${RADIO}`, 'radio', 'Compact', { within: 'frame', state: ['checked', 'false'] });
  await check('bp-agility ui-toolbar[data-slot="toolbar"]', 'toolbar', 'Edit');
  await check(BUTTON, 'button', 'Undo', { within: 'Edit' });
  await check(BUTTON, 'button', 'Redo', { within: 'Edit' });
  await check(BUTTON, 'button', 'Publish request', { state: ['disabled', true] });
  // The roving canvas is one labelled group.
  if (model === 'roving') await check(CANVAS, 'group', 'Canvas');
  // The chrome's names above are its contract; a block's name may add its type or cut its words.
  await check(BLOCK, 'group', 'Hero', { words: true });
  await check(BLOCK, 'group', 'Figure', { words: true });
  await check(`${BLOCK} [data-resize="e"]`, 'slider', 'Figure width', {
    within: 'Figure', state: ['focused', true], words: true,
  });
  return { ok: checks.every((c) => c.ok), checks };
}

/** @param {Tab} tab */
async function readFocus(tab) {
  const { result } = await tab.send('Runtime.evaluate', {
    expression: `(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    })()`,
  });
  try {
    const { node } = await tab.send('DOM.describeNode', { objectId: result.objectId });
    const attrs = new Map();
    const entries = node.attributes ?? [];
    for (let i = 0; i < entries.length; i += 2) attrs.set(entries[i], entries[i + 1]);
    let stop = node.localName;
    if (stop === 'ui-segmented-control-item') stop = `frame:${attrs.get('value')}`;
    if (attrs.has('data-block-id')) stop = `block:${attrs.get('data-block-id')}`;
    if (attrs.get('id') === EXIT) stop = EXIT;
    return { id: node.backendNodeId, stop };
  } finally {
    if (result?.objectId) await tab.send('Runtime.releaseObject', { objectId: result.objectId });
  }
}

/** Walks the canvas by its own model (canvas-walk.mjs), with F2 on the Figure the first time.
 * @param {Tab} tab @param {Section} section */
async function traverse(tab, section) {
  const figure = section.blocks.find((block) => block.type === 'figure');
  const order = section.blocks.map(({ id }) => id);
  const { model, tabStops } = await canvasModel(tab.evaluate, CANVAS);
  const picks = () => tab.evaluate(`document.querySelector('bp-agility').selected`);
  const selected = await picks();
  const entry = order.find((id) => selected.includes(id)) ?? order[0];
  const plan = [{ key: 'Tab', modifiers: 0, stop: 'frame:wide' }, ...walkPlan(model, order, entry, EXIT)];
  const expected = plan.map(({ stop }) => stop);
  const stops = [], seen = new Set();
  let traps = 0, bodyDrops = 0, returnedFromSlider = false, last;
  /** @type {AXNode[] | undefined} */ let nodes, picked;
  for (const { key, modifiers } of plan) {
    await press(tab, key, modifiers);
    const { id, stop } = await readFocus(tab);
    stops.push(stop);
    // A trap: a key that leaves focus put, or a forward Tab back to a visited stop.
    if (stop === 'body') bodyDrops++;
    else if (id === last || (key === 'Tab' && !modifiers && seen.has(id))) traps++;
    seen.add(last = id);
    if (!nodes && figure && stop === `block:${figure.id}`) {
      // The selected block's width handle takes focus on F2.
      await tab.key('F2');
      [nodes, picked] = [await axTree(tab), await picks()];
      await tab.key('Escape');
      returnedFromSlider = (await readFocus(tab)).id === id;
    }
  }
  if (!nodes) [nodes, picked] = [await axTree(tab), await picks()];
  const placed = model === 'roving' ? await positions(tab, nodes, BLOCK, order, picked) : null;
  const ok = !traps && !bodyDrops && returnedFromSlider && (!placed || placed.every((p) => p.ok))
    && stops.length === expected.length && expected.every((stop, i) => stop === stops[i]);
  const keyboard = { ok, model, tabStops, stops, expected, traps, bodyDrops, returnedFromSlider, positions: placed };
  return { keyboard, nodes };
}

/** @param {Window & typeof globalThis} view @param {string} selector */
function canvasText(view, selector) {
  const doc = view.document;
  const canvas = doc.querySelector(selector);
  if (!canvas) return [];
  /** @param {Element} el */
  function background(el) {
    let colour = null;
    for (let node = el; node; node = node.parentElement) {
      const style = view.getComputedStyle(node);
      if (style.opacity !== '1') return null;
      if (colour) continue;
      if (style.backgroundImage !== 'none') return null;
      if (style.backgroundColor !== 'rgba(0, 0, 0, 0)') colour = style.backgroundColor;
    }
    return colour;
  }
  const walker = doc.createTreeWalker(canvas, view.NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  const samples = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const text = node.textContent.trim();
    const style = view.getComputedStyle(el);
    range.selectNodeContents(node);
    if (!text || style.visibility !== 'visible' || !range.getClientRects().length) continue;
    const pt = parseFloat(style.fontSize) * 0.75;
    const large = pt >= 18 || (pt >= 14 && Number(style.fontWeight) >= 700);
    samples.push({ block: el.closest('[data-block-id]')?.getAttribute('data-block-id'),
      text, fg: style.color, bg: background(el), min: large ? 4.5 : 7 });
  }
  return samples;
}

/** @param {{ port: number, section?: Section, timeoutMs?: number }} options */
export async function runM2A11yProof({ port, section = createM1Page(), timeoutMs = 45000 }) {
  if (await chromeUp(port)) throw new Error(`CDP port ${port} is already in use`);
  let chromePid, server, tab;
  try {
    server = await startServer();
    chromePid = await startChrome(port, { waitMs: timeoutMs });
    if (!chromePid) throw new Error(`Chrome on port ${port} did not return a process ID`);
    tab = await openTab(port, { timeoutMs });
    const nav = await tab.send('Page.navigate', { url: server.url });
    if (nav?.errorText) throw new Error(`Editor page did not open: ${nav.errorText}`);
    const loaded = `location.href === ${JSON.stringify(server.url)} && document.readyState === 'complete'`;
    const end = Date.now() + timeoutMs;
    while (!(await tab.evaluate(loaded).catch(() => false))) {
      if (Date.now() >= end) throw new Error('Editor page did not finish loading');
      await pause(50);
    }
    await tab.evaluate(`(async () => {
      await Promise.all(['bp-agility', 'ui-toolbar', 'ui-button', 'ui-segmented-control', 'ui-segmented-control-item']
        .map(name => customElements.whenDefined(name)));
      const editor = document.createElement('bp-agility');
      editor.setAttribute('frame', 'wide');
      editor.setAttribute('skin', 'neutral');
      editor.setAttribute('scheme', 'light');
      const mount = document.getElementById('mount');
      mount.append(editor);
      editor.section = ${JSON.stringify(section)};
      const exit = document.createElement('button');
      exit.id = ${JSON.stringify(EXIT)};
      exit.textContent = 'After editor';
      mount.after(exit);
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    })()`);
    await tab.send('Accessibility.enable');
    /** @type {ReturnType<typeof canvasText>} */
    const colours = await tab.evaluate(`(${canvasText})(window, ${JSON.stringify(CANVAS)})`);
    const samples = colours.map(({ fg, bg, min, ...sample }) => {
      fg = rgbHex(fg);
      bg = rgbHex(bg);
      const ratio = hexColour(fg) && hexColour(bg) ? contrastRatio(fg, bg) : null;
      return { ...sample, fg, bg, ratio, min, ok: ratio !== null && ratio >= min };
    });
    const contrast = { ok: samples.length > 0 && samples.every((sample) => sample.ok), samples };
    const { keyboard, nodes } = await traverse(tab, section);
    const ax = await checkParts(tab, nodes, keyboard.model);
    const names = namesAudit(await blocksSaid(tab, nodes, BLOCK), section.blocks);
    const outline = headingOutline(nodes);
    const ok = ax.ok && names.ok && keyboard.ok && outline.ok && contrast.ok;
    return { ok, ax, names, keyboard, outline, contrast };
  } finally {
    try {
      await tab?.close();
    } finally {
      try {
        await stopOwnedChrome(port, chromePid);
      } finally {
        await server?.close();
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const proof = await runM2A11yProof({ port: 28500 + (process.pid % 1000) });
  console.log(JSON.stringify(proof, null, 2));
  process.exitCode = proof.ok ? 0 : 1;
}
