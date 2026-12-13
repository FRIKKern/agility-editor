// Page probes for the docked preview's browser tests (dev-preview-dock-room), as expressions to evaluate in the tab.
import { waiter } from './keyboard-journey.mjs';

/**
 * Reloads the tab at this window size and text size, so the page starts there.
 * @param {{ send: (method: string, params?: object) => Promise<any>, evaluate: (expression: string) => Promise<any>,
 *   ready: () => Promise<unknown> }} tab
 * @param {number} width @param {number} height @param {number} text the standard font size in px
 */
export async function reloadAt({ send, evaluate, ready }, width, height, text) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
  await evaluate('window.agilityBefore = true');
  await send('Page.reload', {});
  await waiter(evaluate)('!window.agilityBefore && document.readyState === "complete"');
  await ready();
}

export const SURFACE = (/** @type {string} */ value) =>
  `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;

// Where the focused control is: in its preview's box, in the window, above the inspector sheet. Numbers in px.
export const SEEN = (/** @type {string} */ id) => `(() => {
  const r = document.activeElement.getBoundingClientRect(), px = (n) => Math.round(n);
  const region = document.getElementById('${id}'), box = region.getBoundingClientRect();
  const sheet = document.querySelector('.inspector').getBoundingClientRect();
  return { top: px(region.scrollTop), inBox: r.top >= box.top - 1 && r.bottom <= box.bottom + 1,
    inWindow: r.top >= 0 && r.bottom <= innerHeight, aboveSheet: r.bottom <= sheet.top + 1,
    at: [px(r.top), px(r.bottom)], box: [px(box.top), px(box.bottom)], sheet: px(sheet.top) };
})()`;
// 352 px of late content right under the preview's heading, as #515 measured Email's differences arriving.
export const LATE = (/** @type {string} */ id) => `(() => { const late = document.createElement('div');
  late.dataset.late = ''; late.style.height = '352px'; document.querySelector('#${id} > h2').after(late); })()`;

export const BUTTONS = (/** @type {string} */ id) =>
  `[...document.querySelectorAll('#${id} :is(button, [data-slot=button])')]`;
export const SIDEWAYS = (/** @type {string} */ id) => `(() => {
  const region = document.getElementById('${id}'), box = region.getBoundingClientRect();
  const right = box.left + region.clientLeft + region.clientWidth;
  return { sideways: region.scrollWidth - region.clientWidth, cut: ${BUTTONS(id)}.filter((el) => {
    const r = el.getBoundingClientRect();
    const out = r.left < box.left - 0.5 || r.right > right + 0.5;
    return el.checkVisibility() && (out || el.scrollWidth > el.clientWidth);
  }).map((el) => el.textContent) };
})()`;

// The focused control in the box: its ring against the box's shown area (px, negative where cut), and whether the
// control and its ring fit the box at all. BarkUI draws a button slot's ring inside it, and other controls' outside,
// a 2px edge past a 2px gap: 4px. Null with the focus outside the box.
export const RING = (/** @type {string} */ id) => `(() => {
  const region = document.getElementById('${id}'), el = document.activeElement;
  if (el === region || !region.contains(el)) return null;
  const r = el.getBoundingClientRect(), top = region.getBoundingClientRect().top + region.clientTop;
  const shadows = getComputedStyle(el).boxShadow.split(/,(?![^(]*\\))/);
  const ring = shadows.some((shadow) => shadow !== 'none' && !shadow.includes('inset')) ? 4 : 0;
  const px = (n) => Math.round(n * 10) / 10;
  return { name: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 24), ring, at: px(region.scrollTop),
    above: px(r.top - ring - top), below: px(top + region.clientHeight - r.bottom - ring),
    fits: r.height + 2 * ring <= region.clientHeight };
})()`;

// The Terminal's heavy pane (┏ to ┛): its share in the box and the window, its height and the box's, and its line.
export const PANE = `(() => {
  const region = document.getElementById('tui-preview'), pre = region.querySelector('pre');
  const walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT), range = document.createRange();
  let start = false;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const at = start ? -1 : node.nodeValue.indexOf('\\u250f'), last = node.nodeValue.lastIndexOf('\\u251b');
    if (at >= 0) { range.setStart(node, at); start = true; }
    if (start && last >= 0) range.setEnd(node, last + 1);
  }
  const pane = range.getBoundingClientRect(), box = region.getBoundingClientRect();
  const top = Math.max(box.top + region.clientTop, 0);
  const bottom = Math.min(box.top + region.clientTop + region.clientHeight, innerHeight);
  const seen = Math.max(0, Math.min(pane.bottom, bottom) - Math.max(pane.top, top));
  return { share: Math.round(100 * seen / pane.height), pane: Math.round(pane.height), box: region.clientHeight,
    line: region.querySelector('[data-slot=agility-tui-focus]').textContent, scrolled: Math.round(region.scrollTop) };
})()`;
