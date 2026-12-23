// Seam 5, read from the rendered page (docs/SEAMS.md, seam 5, point 4: "The judge checks the rendered page the same
// way in M1, reading the accessibility tree rather than the source"). The real standalone page is served by
// startDevServer and opened at /. Chrome's full accessibility tree (Accessibility.getFullAXTree) and the DOM behind it
// are read as the page loads, and with + Block, More and View open in turn. Every node outside the canvas (the page's
// content, which may keep native elements of its own) is chrome, and the audit fails on:
//   a control (an interactive role) that is neither a ui-* part nor a UI SDK slot (data-slot) inside one: a native
//   button, input, select or textarea, or an element given role="button", that BarkUI did not wrap;
//   an onclick handler, as an attribute or a property;
//   a control, or a rendered interactive ui-* part, with no accessible name;
//   a disabled or checked state in the tree that the element's data-disabled or data-checked does not say (point 2).
// It cannot pass empty: each read must hold enough nodes, the named landmarks and every control in named-controls.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { startDevServer } from '../../scripts/dev.mjs';
import { INTERACTIVE } from '../../scripts/checks/chrome-elements.mjs';
import { chromeUp, freePort, startTestChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { IN_VIEW, lacks, ON_THE_PAGE } from './named-controls.mjs';

/** @typedef {import('./ax-said.mjs').AXNode} AXNode */
/** @typedef {{ backendNodeId: number, nodeName: string, attributes?: string[], children?: DomNode[],
 *   shadowRoots?: DomNode[] }} DomNode */

const CONTROL = new Set(['button', 'checkbox', 'radio', 'switch', 'slider', 'textbox', 'searchbox', 'combobox',
  'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'listbox']);
const GROUP = new Set(['toolbar', 'radiogroup', 'tablist', 'menu', 'menubar', 'group']);
const LANDMARK = new Set(['banner', 'main', 'navigation', 'complementary', 'region', 'contentinfo', 'form', 'search']);
const CANVAS = 'agility-canvas';
// On 2026-12-14 the loaded page held 302 nodes, 161 of them read, and 18 controls outside the canvas.
const MIN_READ = 100;

/** @param {DomNode | undefined} n @returns {Record<string, string>} */
function attrs(n) {
  const a = n?.attributes ?? [];
  return Object.fromEntries(a.flatMap((v, i) => (i % 2 ? [] : [[v, a[i + 1]]])));
}

/** @param {AXNode} n @param {string} name */
const prop = (n, name) => n.properties?.find((p) => p.name === name)?.value.value;

/** One read of the page: the tree, the DOM behind it, and every way chrome breaks seam 5 in it.
 * @param {Awaited<ReturnType<typeof openTab>>} tab @param {string} state */
async function audit(tab, state) {
  const { nodes } = /** @type {{ nodes: AXNode[] }} */ (await tab.send('Accessibility.getFullAXTree'));
  const { root } = /** @type {{ root: DomNode }} */ (await tab.send('DOM.getDocument', { depth: -1, pierce: true }));
  /** @type {Map<number, DomNode>} */ const dom = new Map();
  /** @type {Map<number, DomNode>} */ const up = new Map();
  const walk = (/** @type {DomNode} */ n) => {
    dom.set(n.backendNodeId, n);
    for (const c of [...n.children ?? [], ...n.shadowRoots ?? []]) { up.set(c.backendNodeId, n); walk(c); }
  };
  walk(root);
  const line = (/** @type {DomNode} */ n) => `<${n.nodeName.toLowerCase()}${Object.entries(attrs(n))
    .filter(([k]) => /^(id|role|data-slot|aria-label|onclick)$/.test(k)).map(([k, v]) => ` ${k}="${v}"`).join('')}>`;
  const chain = (/** @type {DomNode} */ n) => {
    const out = [];
    for (let p = up.get(n.backendNodeId); p; p = up.get(p.backendNodeId)) out.push(p);
    return out;
  };
  const inCanvas = (/** @type {DomNode} */ n) => [n, ...chain(n)].some((a) => attrs(a)['data-slot'] === CANVAS);
  const isPart = (/** @type {DomNode} */ n) => /^ui-/i.test(n.nodeName);
  const tree = new Map(nodes.map((n) => [n.nodeId, n]));
  /** The name of the nearest named group around a node, or ''. @param {AXNode} n */
  const groupOf = (n) => {
    for (let p = tree.get(n.parentId ?? ''); p; p = tree.get(p.parentId ?? '')) {
      if (!p.ignored && GROUP.has(p.role?.value ?? '') && p.name?.value) return p.name.value.trim();
    }
    return '';
  };
  /** @type {import('./named-controls.mjs').Control[]} */ const controls = [];
  const failures = [], landmarks = [];
  /** @type {Set<number>} */ const rendered = new Set();
  /** @type {Set<number>} */ const named = new Set();
  const read = nodes.filter((n) => !n.ignored);
  for (const n of read) {
    const d = dom.get(/** @type {number} */ (n.backendDOMNodeId));
    if (!d || inCanvas(d)) continue;
    const role = n.role?.value ?? '', name = n.name?.value?.trim() ?? '', a = attrs(d);
    for (const x of [d, ...chain(d)]) rendered.add(x.backendNodeId);
    if (name && (CONTROL.has(role) || GROUP.has(role))) for (const x of [d, ...chain(d)]) named.add(x.backendNodeId);
    if (LANDMARK.has(role)) landmarks.push([role, name]);
    if (!CONTROL.has(role)) continue;
    controls.push([role, name, groupOf(n)]);
    const slotted = 'data-slot' in a && chain(d).some(isPart);
    if (!isPart(d) && !slotted) failures.push(`${state}: ${role} "${name}" is ${line(d)}, not a ui-* part or its slot`);
    if (!name) failures.push(`${state}: a ${role} with no accessible name: ${line(d)}`);
    const disabled = prop(n, 'disabled') === true, checked = prop(n, 'checked');
    if (disabled !== 'data-disabled' in a) {
      failures.push(`${state}: ${role} "${name}" is disabled ${disabled} in the tree, data-disabled ${!disabled}`);
    }
    if (checked !== undefined && (checked === 'true') !== 'data-checked' in a) {
      failures.push(`${state}: ${role} "${name}" is checked ${checked} in the tree, but data-checked disagrees`);
    }
  }
  for (const d of dom.values()) {
    const tag = d.nodeName.toLowerCase();
    if (!INTERACTIVE.includes(tag) || !rendered.has(d.backendNodeId) || inCanvas(d)) continue;
    if (!named.has(d.backendNodeId) && ![...named].some((id) => chain(/** @type {DomNode} */ (dom.get(id)))
      .includes(d))) failures.push(`${state}: a ${tag} has no accessible name: ${line(d)}`);
  }
  for (const d of dom.values()) {
    if ('onclick' in attrs(d) && !inCanvas(d)) failures.push(`${state}: an onclick handler on ${line(d)}`);
  }
  const props = await tab.evaluate(`[...document.querySelectorAll('*')]
    .filter((e) => e.onclick && !e.closest('[data-slot="${CANVAS}"]')).map((e) => e.outerHTML.split('>')[0] + '>')`);
  for (const p of props) failures.push(`${state}: an onclick property on ${p}`);
  return { state, all: nodes.length, read: read.length, controls, landmarks, failures };
}

/** Waits until the tree says a control is open, or that it isn't. @param {Awaited<ReturnType<typeof openTab>>} tab
 * @param {number | undefined} id its backend node @param {boolean} open */
async function opened(tab, id, open) {
  for (let i = 0; i < 100; i++) {
    const { nodes } = /** @type {{ nodes: AXNode[] }} */ (await tab.send('Accessibility.getFullAXTree'));
    const n = nodes.find((x) => x.backendDOMNodeId === id);
    if (n && (prop(n, 'expanded') === true) === open) return true;
    await pause(50);
  }
  return false;
}

/** Finds a control by role and name in the tree and presses it with the mouse, as seam 5, point 3 says an agent does.
 * It must open. Returns its backend node.
 * @param {Awaited<ReturnType<typeof openTab>>} tab @param {string} role @param {string} name */
async function press(tab, role, name) {
  const { nodes } = /** @type {{ nodes: AXNode[] }} */ (await tab.send('Accessibility.getFullAXTree'));
  const n = nodes.find((x) => !x.ignored && x.role?.value === role && x.name?.value === name);
  assert.ok(n, `no ${role} named "${name}" in the tree`);
  const { model } = await tab.send('DOM.getBoxModel', { backendNodeId: n.backendDOMNodeId });
  const [x1, y1, , , x3, y3] = model.content;
  const at = { x: (x1 + x3) / 2, y: (y1 + y3) / 2, button: 'left', clickCount: 1 };
  await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
  await tab.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
  await tab.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
  assert.ok(await opened(tab, n.backendDOMNodeId, true), `${role} "${name}" did not open`);
  return n.backendDOMNodeId;
}

test('the real standalone page passes seam 5 in its accessibility tree', { timeout: 120000 }, async (t) => {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  /** @type {number | null | undefined} */ let pid;
  /** @type {Awaited<ReturnType<typeof openTab>> | undefined} */ let tab;
  t.after(async () => {
    try {
      if (tab) await Promise.race([tab.close(), pause(2000, undefined, { ref: false })]);
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1,
    mobile: false });
  assert.equal((await tab.send('Page.navigate', { url: server.url })).errorText, undefined);
  for (let i = 0; i < 200; i++) {
    const ready = await tab.evaluate(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false);
    if (ready) break;
    await pause(50);
  }
  await tab.evaluate('document.fonts.ready');
  const page = tab;
  const read = async (/** @type {string} */ state, wanted = ON_THE_PAGE) => {
    const r = await audit(page, state);
    t.diagnostic(`${state}: ${r.all} nodes, ${r.read} read, ${r.controls.length} controls, ` +
      `landmarks ${r.landmarks.map(([role, name]) => (name ? `${role} "${name}"` : role)).join(', ')}`);
    // Not empty: a page that failed to boot, or a tree read too soon, has none of these.
    assert.ok(r.read >= MIN_READ, `${state}: only ${r.read} nodes read, fewer than ${MIN_READ}`);
    for (const want of [['banner', ''], ['main', ''], ['navigation', 'Page'], ['complementary', 'Inspector'],
      ['region', 'Proof']]) {
      assert.ok(r.landmarks.some(([role, name]) => role === want[0] && name === want[1]),
        `${state}: no ${want[0]} landmark${want[1] ? ` named "${want[1]}"` : ''}`);
    }
    const gone = lacks(r.controls, wanted).map((line) => `${state}: ${line}`);
    assert.ok(!gone.length, gone.join('\n'));
    return r;
  };
  // With nothing chosen the panel is away (panel-away.js), so a block is chosen: all there is to read is read.
  await tab.evaluate(`document.querySelector('bp-agility').select(['h1']),
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
  const reads = [await read('loaded')];
  for (const name of ['+ Block', 'More', 'View']) {
    const button = await press(tab, 'button', name);
    reads.push(await read(`${name} open`, name === 'View' ? [...ON_THE_PAGE, ...IN_VIEW] : ON_THE_PAGE));
    await tab.key('Escape');
    assert.ok(await opened(tab, button, false), `Escape did not close ${name}`);
  }
  // The opened popovers add their own controls to the read: + Block's filter and block buttons, More's Reset.
  assert.ok(reads[1].controls.length > reads[0].controls.length, 'the + Block popover added no controls');
  assert.ok(reads[2].controls.some(([role, name]) => role === 'button' && /Reset/.test(name)), 'More shows no Reset');
  assert.deepEqual(reads.flatMap((r) => r.failures), []);
});
