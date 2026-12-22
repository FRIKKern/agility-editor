// One author in one browser tab with a long article open: finds a block, presses, types, and reads where the pinned
// controls, the strip behind them and the inspector stand (scripts/dev-pinned-*.test.mjs).
import { devLooks } from './dev-looks.mjs';
import { longArticle } from './long-article.mjs';
import { keyboard } from '../scripts/lib/keyboard-journey.mjs';

/** @typedef {import('./dev-looks.mjs').LOOKS[number]} Look */
export const ADD = '[data-slot=agility-block-popover] ui-popover-trigger button';
export const TOOLS = { add: ADD, history: '[data-slot=agility-bar] > ui-toolbar', check: '#check button' };
export const UNDO = 'ui-button[aria-label=Undo] [data-slot=button]';
export const EDITOR = "document.querySelector('bp-agility')";
export const block = (/** @type {string} */ id) => `document.querySelector('[data-block-id="${id}"]')`;

/** Where the strip ends (0 without one), where the sheet starts, and what each control's box is. */
export const SEEN = `(() => {
  const box = (el) => { const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom }; };
  const strip = document.querySelector('[data-slot=agility-pinned-bar]'), aside = document.querySelector('.inspector');
  const shown = !!strip?.checkVisibility(), sheet = getComputedStyle(aside);
  const tools = {};
  for (const [name, at] of Object.entries(${JSON.stringify(TOOLS)})) {
    const el = document.querySelector(at), r = box(el);
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    tools[name] = { ...r, reach: r.top >= 0 && r.bottom <= innerHeight && el.contains(hit) };
  }
  return { strip: shown ? box(strip) : null, over: shown ? box(strip).bottom : 0, tools, inspector: box(aside),
    end: sheet.position === 'sticky' && sheet.bottom !== 'auto' ? box(aside).top : innerHeight, high: innerHeight,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
})()`;

/** The focused control's name, and whether it is whole, ringed and on top. */
export const STOP = `(() => {
  const el = document.activeElement, r = el.getBoundingClientRect();
  const at = (y) => { const hit = document.elementFromPoint((r.left + r.right) / 2, y);
    return !!hit && (el.contains(hit) || hit.contains(el)); };
  return { name: (el.dataset.blockId ?? el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 24),
    seen: r.top >= 0 && r.bottom <= innerHeight && el.matches(':focus-visible') && at(r.top + 3) && at(r.bottom - 3),
    box: [r.top, r.bottom].map(Math.round) };
})()`;

/** Where the key note lies, and which shown controls or state words it covers. */
export const NOTE = `(() => {
  const note = document.querySelector('[data-slot=agility-key-note]'), n = note.getBoundingClientRect();
  const at = '.top button, ui-button [data-slot=button], .inspector input, .inspector textarea, '
    + '[data-slot=agility-pinned-bar] span';
  const covers = [...document.querySelectorAll(at)].filter((el) => {
    const r = el.getBoundingClientRect();
    return el.checkVisibility() && r.width && r.left < n.right && n.left < r.right && r.top < n.bottom
      && n.top < r.bottom;
  }).map((el) => el.textContent.trim().slice(0, 20) || el.name);
  return { text: note.textContent.slice(0, 40), top: Math.round(n.top), bottom: Math.round(n.bottom), covers };
})()`;

/** Run before the page's own script: scrolls down as soon as there is a page to scroll, and holds it tall enough. */
export const FAR = `new MutationObserver((_, seen) => {
  if (!document.querySelector('.details')) return;
  seen.disconnect();
  document.body.style.minHeight = '4000px';
  scrollTo({ top: 500, behavior: 'instant' });
}).observe(document, { childList: true, subtree: true })`;

/** Where the writing point stands in the open text: its line's top and bottom, and how many characters come before
 * it. A textarea doesn't say, so its words are set once more in a box as wide, unseen, up to the point. `off` is how
 * far that copy's height is from the textarea's own: a measure that doesn't match proves nothing. Null when shut. */
export const CARET = `(() => {
  const open = document.querySelector('[data-slot=agility-text]'), at = document.activeElement;
  if (!open || !(open === at || open.contains(at))) return null;
  if (at.localName !== 'textarea') {
    const seen = getSelection();
    if (!seen.rangeCount || !open.contains(seen.focusNode)) return null;
    const range = seen.getRangeAt(0).cloneRange(), line = range.getClientRects()[0];
    range.setStart(open, 0);
    return line ? { top: line.top, bottom: line.bottom, before: range.toString().length, off: 0 } : null;
  }
  const copy = document.createElement('div'), point = document.createElement('span'), box = at.getBoundingClientRect();
  const style = getComputedStyle(at);
  for (const key of ['font', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textAlign', 'textIndent', 'direction',
    'fontKerning', 'fontFeatureSettings', 'padding', 'border', 'boxSizing']) copy.style[key] = style[key];
  Object.assign(copy.style, { position: 'fixed', top: box.top + 'px', left: box.left + 'px', width: box.width + 'px',
    visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
  point.textContent = '\\u200b';
  copy.append(at.value.slice(0, at.selectionStart), point, at.value.slice(at.selectionStart));
  document.body.append(copy);
  const { top, bottom } = point.getBoundingClientRect(), off = copy.getBoundingClientRect().height - box.height;
  copy.remove();
  return { top, bottom, before: at.selectionStart, off };
})()`;

/** @param {import('node:test').TestContext} t @param {Look} look */
export async function writer(t, look, section = longArticle()) {
  const tab = await devLooks(t), { evaluate, send, still, wait } = tab;
  const { press } = keyboard(send);
  await tab.open(look, section);
  const settle = async () => { await still(); await still(); };
  const mouse = async (/** @type {number} */ x, /** @type {number} */ y, times = 1) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
    }
    await settle();
  };
  const click = async (/** @type {string} */ selector) => {
    const [x, y] = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})
      .getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
    await mouse(x, y);
  };
  /** Finds a block as a reader would, and chooses it. Not part of any count. */
  const choose = async (/** @type {string} */ id) => {
    await evaluate(`${block(id)}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await settle();
    const [x, y] = await evaluate(`(() => { const r = ${block(id)}.getBoundingClientRect();
      return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; })()`);
    await mouse(x, y);
    await wait(`${EDITOR}.selected.join() === '${id}'`);
    await settle();
  };
  return { ...tab, press, settle, mouse, click, choose, see: () => evaluate(SEEN) };
}
