// All runs on the loaded page, including small print, labels, field values and disabled controls.
// BarkUI buttons use a fill or a border. A segmented control has an inset selection edge.
import { ok, rejects } from 'node:assert/strict';
import { ring } from './m3-focus.mjs';
export { ring };
import { law } from './m3-accessibility.mjs';
import { rgbHex } from '../../judge/browser/measure.mjs';
import { contrastRatio, hexColour } from '../../judge/lib/colour.mjs';

// Chrome may serialize the same no-repeat for all layers once or once per patch. Check every
// layer's actual footprint. Only the sixteen non-repeating BarkUI corner gradients are outside the ink.
export function cornerPaint(style) {
  const sizes = style.backgroundSize.split(/,\s*/);
  return style.backgroundImage.match(/linear-gradient\(/g)?.length === 16
    && style.backgroundRepeat.split(/,\s*/).every((r) => /^no-repeat( no-repeat)?$/.test(r))
    && sizes.length === 16 && sizes.every((size) => /^(1|2)px( (1|2)px)?$/.test(size));
}

/** Serialized into the inspected page. @param {Window & typeof globalThis} view */
function paint(view, selector, cornerPaint) {
  const doc = view.document, root = doc.querySelector(selector);
  const css = (el) => view.getComputedStyle(el);
  const clear = 'rgba(0, 0, 0, 0)';
  const visible = (el) => el.getClientRects().length && css(el).visibility === 'visible'
    && el.checkVisibility({ opacityProperty: true });
  const background = (el) => {
    let bg;
    for (let p = el; p; p = p.parentElement) {
      const style = css(p);
      // BarkUI paints the stepped corners with sixteen tiny patches outside the text.
      const corners = style.backgroundImage !== 'none' && cornerPaint(style);
      // Terminal has two 8px scroll shadows at the edges. Its text sits on the solid ground.
      const edges = p.matches('pre[data-slot=agility-tui-frame]')
        && style.backgroundSize.split(', ').slice(0, 4).join(' ') === '24px 100% 24px 100% 8px 100% 8px 100%'
        && style.backgroundImage.match(/gradient\(/g)?.length === 4;
      if (style.opacity !== '1' || (!bg && style.backgroundImage !== 'none' && !corners && !edges)) {
        throw new Error('Unknown paint: ' + p.localName + ' ' + p.dataset.slot + ' opacity ' + style.opacity
          + ' sizes ' + style.backgroundSize + ' repeat ' + style.backgroundRepeat);
      }
      if (!bg && style.backgroundColor !== clear) bg = style.backgroundColor;
    }
    return bg;
  };
  // Words (writing-page.css), and off with no save failed (docs/decisions/0015).
  const PLACE = ':root[data-sheet] :is(.top, .inspector, [data-slot=agility-bar])';
  const IN = '[data-slot=popover-content] *';
  const WORD = PLACE + ' :is([data-slot=button], [data-slot=popover-trigger])'
    + `:not([data-variant=solid], ${IN}, ui-dialog *)`;
  const OFF = WORD + '[data-disabled]:not(:root:has(#draft-error:not(:empty, [data-saving])) *)';
  const text = [], boundary = [];
  const history = doc.activeElement?.matches('[role=toolbar] :is(button, [role=button])')
    && ['Undo', 'Redo'].includes(doc.activeElement.textContent.trim()) ? doc.activeElement : null;
  const historyText = [], historyEdges = [];
  const walker = doc.createTreeWalker(root, view.NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = node.textContent.trim(), el = node.parentElement;
    range.selectNodeContents(node);
    if (words && range.getClientRects().length && visible(el)) {
      // Transparent half-block glyphs are the pixels of a figure, not spoken terminal text.
      if (el.matches('pre[data-slot=agility-tui-frame] > span[aria-hidden=true]') && /^▀+$/.test(words)
        && css(el).color === clear && css(el).backgroundImage.startsWith('linear-gradient(')) continue;
      const kind = el.closest('[data-slot=agility-form] dd') ? 'value'
        : el.closest('[data-slot=agility-eyebrow]') ? 'eyebrow'
        : el.closest('[data-slot=dialog-description]') ? 'description'
        : el.closest('#draft-error') ? 'notice'
        : el.closest('[data-slot=field-error]') ? 'validation'
        : el.closest('[role=option]:focus') ? 'option'
        : el.closest('[data-disabled]') ? 'disabledText'
        : el.matches('[data-slot=agility-mail-preheader]') ? 'preheader'
        : el.matches('[data-slot=agility-mail-inbox-note]') ? 'inbox'
        : el.closest('pre[data-slot=agility-tui-frame]') ? 'terminal'
        : el.matches('[data-slot=agility-form] > p:last-child') ? 'note' : '';
      text.push([words.slice(0, 60), css(el).color, background(el), !!el.closest('bp-agility [data-block-id]'), kind,
        !!el.closest(OFF)]);
      if (history?.contains(el)) historyText.push(text.at(-1));
    }
  }
  for (const el of root.querySelectorAll('input, textarea')) {
    if (!visible(el)) continue;
    const words = el.value || el.placeholder;
    if (!words) continue;
    const ink = el.value ? css(el) : view.getComputedStyle(el, '::placeholder');
    if (ink.opacity !== '1') throw Error('faded field or placeholder: ' + words);
    const kind = el.matches('.inspector [readonly][name=text]') ? 'bound' : el.disabled ? 'disabledText' : '';
    text.push([words, ink.color, background(el), false, kind]);
  }
  // Each resize handle is a filled square separated from its block by a contrasting border.
  for (const el of root.querySelectorAll('[data-resize]')) {
    if (!visible(el)) continue;
    const style = css(el);
    boundary.push(['resize ' + el.dataset.resize, style.backgroundColor, style.borderTopColor]);
  }
  // The checkbox includes its label. The square is a pseudo-element.
  for (const el of root.querySelectorAll('[role=checkbox]')) {
    if (!visible(el)) continue;
    const box = view.getComputedStyle(el, '::before');
    const edge = parseFloat(box.borderTopWidth) > 0 ? box.borderTopColor : box.backgroundColor;
    boundary.push([el.textContent, edge, background(el)]);
  }
  let inline = false;
  const name = (el) => el.ariaLabel || el.textContent.trim().slice(0, 25) || el.dataset.slot;
  const controls = '[data-slot=agility-form] dd, button, [role=button], input, textarea, select, '
    + '[data-slot=dialog-content], [data-slot=agility-mail-full-size], '
    + '[role=radiogroup], [role=toolbar], [data-slot=select-content], [data-slot=popover-content], '
    + '[data-slot=agility-action], [data-slot=agility-block][data-block-id], [data-slot=segmented-control-indicator]';
  for (const el of root.querySelectorAll(controls)) {
    if (!visible(el)) continue;
    const style = css(el);
    // A row of buttons with no frame of its own: each button is measured by itself. While a block's words are written,
    // their box has the line, and is measured too.
    if (el.matches('[role=toolbar]') && !parseFloat(style.borderTopWidth)) continue;
    if (el.dataset.slot === 'agility-block' && el.querySelector('textarea[data-slot=agility-text]')) continue;
    const outside = background(el.parentElement);
    // No frame there. A switch has it round what is chosen.
    if (style.borderTopColor === clear && (el.matches(`${PLACE} [role=radiogroup]:not(${IN})`)
      || (el.matches(WORD) && background(el) === outside))) {
      // A focused Undo or Redo has its ring all the way round.
      if (el === history) for (let side = 0; side < 4; side++) {
        boundary.push([name(el), style.boxShadow.match(/rgb\([^)]+\)/)?.[0], outside]);
        historyEdges.push(boundary.at(-1));
      }
      continue;
    }
    if (el.dataset.slot === 'agility-block' && !el.matches(':hover, [aria-selected=true]')) {
      for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
        if (style['border' + side + 'Color'] !== clear) throw Error('resting block has a visible edge');
      }
    } else if (el.dataset.slot === 'agility-text') {
      // Without a border, it exists only while editing. Its ring is its boundary.
      if (inline || el !== doc.activeElement) throw Error('unfocused inline editor');
      inline = true;
    } else if (el.dataset.slot === 'segmented-control-indicator') {
      const edge = style.boxShadow.match(/rgb\([^)]+\)/)?.[0];
      boundary.push(['selection', edge, outside]);
    } else {
      for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
        const border = parseFloat(style['border' + side + 'Width']) > 0 && style['border' + side + 'Color'];
        const fill = background(el);
        boundary.push([name(el), border && border !== clear ? border : fill, outside]);
        if (el === history) historyEdges.push(boundary.at(-1));
      }
    }
  }
  // A destructive action mixes its fill in OKLab. Ask Chrome for the painted sRGB.
  const ctx = doc.createElement('canvas').getContext('2d');
  for (const pair of [...text, ...boundary]) {
    for (const i of [1, 2]) {
      if (!pair[i]?.startsWith('oklab(')) continue;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = pair[i];
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a !== 255) throw Error('translucent paint');
      pair[i] = 'rgb(' + [r, g, b].join(', ') + ')';
    }
  }
  return { text, boundary, inline, historyText, historyEdges };
}

export function ratio(ink, bg, label) {
  const a = rgbHex(ink), b = rgbHex(bg);
  ok(hexColour(a) && hexColour(b), 'ungraded pair ' + ink + ' on ' + bg + ': ' + label);
  return contrastRatio(a, b);
}

export async function readPaint(tab, selector) {
  // Let the page's own transitions complete before reading the settled state.
  await tab.evaluate(`document.body.offsetHeight;
    Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition)
    .map(a => a.finished)).then(() => true)`);
  const inspect = `(${paint})(window, ${JSON.stringify(selector)}, ${cornerPaint})`;
  const { text, boundary, inline, historyText, historyEdges } = await tab.evaluate(inspect);
  ok(text.length && boundary.length, 'no visible text or boundaries in ' + selector);
  if (selector === 'body') {
    // On a phone the header is away while a text is open, and Undo stands there.
    const away = await tab.evaluate("document.querySelector('.top').checkVisibility() === false");
    ok(text.some((r) => r[3]) && text.some((r) => !r[3] && r[0] === (away ? 'Undo' : 'Check page')),
      'canvas and chrome text');
  }
  const minimum = (pairs, law) => Math.min(...pairs.map(([name, fg, bg, , kind, off]) => {
    const value = ratio(fg, bg, name), floor = off ? 4.5 : law;
    ok(value >= floor, `${kind || 'paint'}: ${name}: ${value} below ${floor}:1 (${fg} on ${bg})`);
    return value;
  }));
  /** @type {{bound?: number, value?: number, note?: number, validation?: number,
   * description?: number, notice?: number, eyebrow?: number, disabledText?: number, option?: number,
   * preheader?: number, inbox?: number, terminal?: number}} */
  const specific = {};
  for (const key of ['bound', 'value', 'note', 'validation', 'preheader', 'inbox', 'terminal',
    'description', 'notice', 'eyebrow', 'disabledText', 'option']) {
    const runs = text.filter((r) => r[4] === key);
    if (runs.length) specific[key] = minimum(runs, law.threshold.text);
  }
  const inlineFocus = inline ? await ring(tab, 'inline Heading') : undefined;
  const historyPaint = historyText.length && historyEdges.length === 4 ? {
    text: minimum(historyText, law.threshold.text), boundary: minimum(historyEdges, law.threshold.nonText),
  } : undefined;
  return { ...specific, historyPaint, inlineFocus, samples: text.length,
    text: minimum(text.filter((r) => !r[5]), law.threshold.text),
    boundary: Math.min(inlineFocus ?? Infinity, minimum(boundary, law.threshold.nonText)) };
}

// Change just the target's ink, and restore it even when an unexpected check fails.
export async function plantInk(tab, target, failure, ink = 'var(--bark-danger-text)', scope = 'body') {
  const style = target + '.style';
  const before = await tab.evaluate(`[${style}.color, ${style}.getPropertyPriority('color')]`);
  await tab.evaluate(`${style}.setProperty('color', ${JSON.stringify(ink)}, 'important')`);
  try {
    await rejects(readPaint(tab, scope), failure);
  } finally {
    await tab.evaluate(`${style}.setProperty('color', ...${JSON.stringify(before)})`);
  }
}
