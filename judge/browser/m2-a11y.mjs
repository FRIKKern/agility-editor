import { mkdirSync, rmSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { chromeUp, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from '../../src/element/chrome-harness.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { contrastRatio, hexColour } from '../judge.mjs';
import { rgbHex } from './measure.mjs';

/** @typedef {Awaited<ReturnType<typeof openTab>>} Tab */
/** @typedef {ReturnType<typeof createM1Page>} Section */
/** @typedef {{ nodeId: string, backendDOMNodeId?: number, parentId?: string, childIds?: string[],
 *   ignored: boolean, name?: { value: string }, role?: { value: string },
 *   properties?: { name: string, value: { value: unknown } }[] }} AXNode */

const CANVAS = 'bp-agility [data-slot="agility-canvas"]';
const BLOCK = `${CANVAS} [data-slot="agility-block"]`;
const FRAME = 'bp-agility ui-segmented-control[data-slot="segmented-control"]';
const RADIO = 'ui-segmented-control-item[data-slot="segmented-control-item"]';
const BUTTON = 'bp-agility ui-button [data-slot="button"]';
const EXIT = 'after-editor';

/** @param {Tab} tab @returns {Promise<AXNode[]>} */
async function axTree(tab) {
  const { nodes } = await tab.send('Accessibility.getFullAXTree');
  return nodes;
}

/** @param {AXNode | undefined} node @param {string} name */
function axProperty(node, name) {
  return node?.properties?.find((p) => p.name === name)?.value.value;
}

/** @param {Tab} tab @param {AXNode[]} nodes */
async function checkParts(tab, nodes) {
  const { root } = await tab.send('DOM.getDocument');
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const byBackendId = new Map(nodes.filter((n) => !n.ignored).map((n) => [n.backendDOMNodeId, n]));
  const checks = [];
  const matched = new Map();
  /** @param {string} selector @param {string} role @param {string} name
   * @param {{ within?: string, state?: [string, unknown] }} options */
  async function check(selector, role, name, { within, state } = {}) {
    const { nodeIds } = await tab.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    const candidates = await Promise.all(nodeIds.map(async (nodeId) => {
      const { node } = await tab.send('DOM.describeNode', { nodeId });
      return byBackendId.get(node.backendNodeId);
    }));
    const node = candidates.find((n) => n?.role?.value === role && n.name?.value === name);
    matched.set(name, node);
    let parent = byId.get(node?.parentId);
    const ancestor = matched.get(within);
    while (parent && parent !== ancestor) parent = byId.get(parent.parentId);
    const actual = state && axProperty(node, state[0]);
    const ok = Boolean(node && (!within || parent) && (!state || actual === state[1]));
    checks.push({ role, name, within, state: state?.[0], expected: state?.[1], actual, ok });
  }
  await check(FRAME, 'radiogroup', 'Frame');
  await check(`${FRAME} ${RADIO}`, 'radio', 'Wide', { within: 'Frame', state: ['checked', 'true'] });
  await check(`${FRAME} ${RADIO}`, 'radio', 'Compact', { within: 'Frame', state: ['checked', 'false'] });
  await check('bp-agility ui-toolbar[data-slot="toolbar"]', 'toolbar', 'Edit');
  await check(BUTTON, 'button', 'Undo', { within: 'Edit' });
  await check(BUTTON, 'button', 'Redo', { within: 'Edit' });
  await check(BUTTON, 'button', 'Publish request', { state: ['disabled', true] });
  await check(BLOCK, 'group', 'Hero');
  await check(BLOCK, 'group', 'Figure');
  await check(`${BLOCK} [data-resize="e"]`, 'slider', 'Figure width', {
    within: 'Figure', state: ['focused', true],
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

/** @param {Tab} tab @param {Section} section */
async function traverse(tab, section) {
  const figure = section.blocks.find((block) => block.type === 'figure');
  const expected = ['frame:wide', ...section.blocks.map(({ id }) => `block:${id}`), EXIT];
  const stops = [];
  const seen = new Set();
  let traps = 0, bodyDrops = 0, returnedFromSlider = false;
  /** @type {AXNode[] | undefined} */ let nodes;
  for (const _ of expected) {
    await tab.key('Tab');
    const { id, stop } = await readFocus(tab);
    stops.push(stop);
    if (stop === 'body') bodyDrops++;
    else if (seen.has(id)) traps++;
    seen.add(id);
    if (!nodes && figure && stop === `block:${figure.id}`) {
      // The width handle is exposed when the block is selected and takes focus on F2.
      await tab.key('F2');
      nodes = await axTree(tab);
      await tab.key('Escape');
      returnedFromSlider = (await readFocus(tab)).id === id;
    }
    if (stop === EXIT) break;
  }
  const ok = !traps && !bodyDrops && returnedFromSlider
    && stops.length === expected.length && expected.every((stop, i) => stop === stops[i]);
  return { keyboard: { ok, stops, expected, traps, bodyDrops, returnedFromSlider }, nodes: nodes ?? await axTree(tab) };
}

/** @param {AXNode[]} nodes */
function headingOutline(nodes) {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const pending = nodes.filter((node) => !node.parentId).reverse();
  const headings = [];
  while (pending.length) {
    const node = pending.pop();
    if (!node.ignored && node.role?.value === 'heading') {
      headings.push({ level: Number(axProperty(node, 'level')), text: node.name?.value.trim() ?? '' });
    }
    for (const id of [...(node.childIds ?? [])].reverse()) {
      if (byId.has(id)) pending.push(byId.get(id));
    }
  }
  const skippedLevels = headings.filter(({ level }, i) => level > (headings[i - 1]?.level ?? 0) + 1).length;
  const ok = headings[0]?.level === 1 && skippedLevels === 0
    && headings.every(({ level, text }) => Number.isInteger(level) && level >= 1 && level <= 6 && text);
  return { ok, headings, skippedLevels };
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

/** @param {number} pid @param {NodeJS.Signals | 0} signal */
function signalChrome(pid, signal) {
  try {
    process.kill(pid, signal);
    return true;
  } catch (err) {
    if (err.code !== 'ESRCH') throw err;
    return false;
  }
}

/** @param {number} pid */
async function stopChrome(pid) {
  if (!signalChrome(-pid, 'SIGTERM')) signalChrome(pid, 'SIGTERM');
  for (let i = 0; i < 40 && signalChrome(pid, 0); i++) await pause(50);
  if (signalChrome(pid, 0)) {
    if (!signalChrome(-pid, 'SIGKILL')) signalChrome(pid, 'SIGKILL');
    for (let i = 0; i < 40 && signalChrome(pid, 0); i++) await pause(50);
    if (signalChrome(pid, 0)) throw new Error('headless Chrome did not exit');
  }
}

/** @param {{ port: number, section?: Section, timeoutMs?: number }} options */
export async function runM2A11yProof({ port, section = createM1Page(), timeoutMs = 45000 }) {
  if (await chromeUp(port)) throw new Error(`CDP port ${port} is already in use`);
  const dir = profileDir(port);
  mkdirSync(dir);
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
    const ax = await checkParts(tab, nodes);
    const outline = headingOutline(nodes);
    return { ok: ax.ok && keyboard.ok && outline.ok && contrast.ok, ax, keyboard, outline, contrast };
  } finally {
    try {
      await tab?.close();
    } finally {
      try {
        if (chromePid) await stopChrome(chromePid);
      } finally {
        try {
          await server?.close();
        } finally {
          rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
        }
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const proof = await runM2A11yProof({ port: 28500 + (process.pid % 1000) });
  console.log(JSON.stringify(proof, null, 2));
  process.exitCode = proof.ok ? 0 : 1;
}
