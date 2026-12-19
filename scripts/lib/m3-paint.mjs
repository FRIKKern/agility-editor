// All runs on the loaded page, including small print, labels, field values and disabled controls.
// BarkUI buttons use a fill or a border. A segmented control has a shared track and an inset selection edge.
import { ok } from 'node:assert/strict';
import { law } from './m3-accessibility.mjs';
import { rgbHex } from '../../judge/browser/measure.mjs';
import { contrastRatio, hexColour } from '../../judge/lib/colour.mjs';

/** Serialized into the inspected page. @param {Window & typeof globalThis} view */
function paint(view, selector) {
  const doc = view.document, root = doc.querySelector(selector);
  const css = (el) => view.getComputedStyle(el);
  const clear = 'rgba(0, 0, 0, 0)';
  const visible = (el) => el.getClientRects().length && css(el).visibility === 'visible';
  const background = (el) => {
    let bg;
    for (let p = el; p; p = p.parentElement) {
      const style = css(p);
      // BarkUI paints the stepped corners with sixteen tiny patches outside the text.
      const corners = style.getPropertyValue('--bark-corner-ink') && style.backgroundSize.split(', ')
        .length === 16 && style.backgroundRepeat === 'no-repeat';
      if (style.opacity !== '1' || (!bg && style.backgroundImage !== 'none' && !corners)) {
        throw new Error('Unknown paint: ' + p.localName + ' ' + p.dataset.slot);
      }
      if (!bg && style.backgroundColor !== clear) bg = style.backgroundColor;
    }
    return bg;
  };
  const text = [], boundary = [];
  const walker = doc.createTreeWalker(root, view.NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = node.textContent.trim(), el = node.parentElement;
    range.selectNodeContents(node);
    if (words && range.getClientRects().length && visible(el)) {
      text.push([words.slice(0, 60), css(el).color, background(el), !!el.closest('bp-agility [data-block-id]')]);
    }
  }
  for (const el of root.querySelectorAll('input, textarea')) {
    if (!visible(el)) continue;
    const words = el.value || el.placeholder;
    if (words) text.push([words, el.value ? css(el).color : view.getComputedStyle(el, '::placeholder').color,
      background(el)]);
  }
  // Each resize handle is a filled square separated from its block by a contrasting border.
  for (const el of root.querySelectorAll('[data-resize]')) {
    if (!visible(el)) continue;
    const style = css(el);
    boundary.push(['resize ' + el.dataset.resize, style.backgroundColor, style.borderTopColor]);
  }
  // The checkbox itself includes its label. The square is a pseudo-element.
  for (const el of root.querySelectorAll('[role=checkbox]')) {
    if (!visible(el)) continue;
    const box = view.getComputedStyle(el, '::before');
    const edge = parseFloat(box.borderTopWidth) > 0 ? box.borderTopColor : box.backgroundColor;
    boundary.push([el.textContent, edge, background(el)]);
  }
  const controls = 'button, [role=button], input, textarea, select, [role=radiogroup], [role=toolbar], '
    + '[data-slot=agility-action], [data-slot=agility-block][data-block-id], [data-slot=segmented-control-indicator]';
  for (const el of root.querySelectorAll(controls)) {
    if (!visible(el)) continue;
    const style = css(el), name = el.ariaLabel || el.textContent.trim().slice(0, 25) || el.dataset.slot;
    const outside = background(el.parentElement);
    if (el.dataset.slot === 'segmented-control-indicator') {
      const edge = style.boxShadow.match(/rgb\([^)]+\)/)?.[0];
      boundary.push(['selection', edge, outside]);
    } else {
      for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
        const border = parseFloat(style['border' + side + 'Width']) > 0 && style['border' + side + 'Color'];
        const fill = background(el);
        boundary.push([name, border && border !== clear ? border : fill, outside]);
      }
    }
  }
  return { text, boundary };
}

function ratio(ink, bg, label) {
  const a = rgbHex(ink), b = rgbHex(bg);
  ok(hexColour(a) && hexColour(b), 'ungraded pair ' + ink + ' on ' + bg + ': ' + label);
  return contrastRatio(a, b);
}

export async function readPaint(tab, selector) {
  // Let the page's own finite colour and disabled-state transitions complete before reading the settled state.
  await tab.evaluate(`Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition)
    .map(a => a.finished)).then(() => true)`);
  const { text, boundary } = await tab.evaluate(`(${paint})(window, ${JSON.stringify(selector)})`);
  ok(text.length && boundary.length, 'no visible text or boundaries in ' + selector);
  if (selector === 'body') {
    ok(text.some((r) => r[3]) && text.some((r) => !r[3] && r[0] === 'Check page'), 'canvas and chrome text');
  }
  const minimum = (pairs, floor) => Math.min(...pairs.map(([name, fg, bg]) => {
    const value = ratio(fg, bg, name);
    ok(value >= floor, `${name}: ${value} below ${floor}:1 (${fg} on ${bg})`);
    return value;
  }));
  return { samples: text.length, text: minimum(text, law.threshold.text),
    boundary: minimum(boundary, law.threshold.nonText) };
}

// BarkUI draws the focus edge and gap as its first two shadows, in reverse order when inset.
// The header's native link has an outline against the page instead.
export async function ring(tab, id) {
  const [shadow, outline, ground] = await tab.evaluate(`(() => {
    const el = document.activeElement, style = getComputedStyle(el);
    if (!el.matches(':focus-visible')) throw new Error('No keyboard focus on ' + el.localName);
    const edge = parseFloat(style.outlineWidth) > 0 && style.outlineColor;
    return [style.boxShadow, edge, getComputedStyle(document.documentElement).backgroundColor];
  })()`);
  const [first, second] = shadow.match(/rgb\([^)]+\)/g) ?? [];
  const value = first && second ? ratio(first, second, id) : ratio(outline, ground, id);
  ok(value >= law.threshold.nonText, id + ' focus contrast ' + value);
  return value;
}
