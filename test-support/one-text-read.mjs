// What an author sees in the editor, read from the drawn page, and the same words read from the saved document. The
// first two functions run in the page. They go by what is drawn (words, slant, weight, links, places), so they read
// any way of building it alike: one text box, many, or none open.
import { tidy } from './one-text-judge.mjs';

/** Every paragraph, heading, list item and picture in view of the author on the page, from the top.
 * @returns {import('./one-text-judge.mjs').Seen[]} */
export function seen() {
  const canvas = document.querySelector('[data-slot=agility-canvas]');
  const aside = '[role=status], [role=alert], [role=note], [role=tooltip], [role=dialog], '
    + '[role=alertdialog], [aria-hidden=true]';
  /** @type {{ on: Element, picture?: boolean, runs: any[], rects: DOMRect[] }[]} */ const groups = [];
  const flows = (el) => /^(inline|contents|ruby)/.test(getComputedStyle(el).display);
  const group = (/** @type {Element} */ el) => {
    let on = el;
    while (on !== canvas && flows(on)) on = on.parentElement;
    const last = groups[groups.length - 1];
    if (last && last.on === on && !last.picture) return last;
    groups.push({ on, runs: [], rects: [] });
    return groups[groups.length - 1];
  };
  const walk = document.createTreeWalker(canvas, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const el = /** @type {HTMLElement} */ (node.nodeType === 3 ? node.parentElement : node);
    if (el.closest(aside) || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    if (node.nodeType === 1) {
      const rect = el.getBoundingClientRect();
      if (el.localName === 'br') group(el).runs.push({ text: '\n' });
      else if (el.localName === 'img' && rect.width > 1) {
        const alt = el.getAttribute('alt') ?? '';
        groups.push({ on: el, picture: true, runs: [{ text: `[picture] ${alt}` }], rects: [rect] });
      } else if (el.localName === 'textarea') {
        const box = group(el);
        box.runs.push({ text: /** @type {HTMLTextAreaElement} */ (el).value });
        box.rects.push(rect);
      }
      continue;
    }
    if (el.localName === 'textarea') continue;
    const range = document.createRange(), look = getComputedStyle(el);
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0);
    // A name for screen readers alone is a pixel wide.
    if (node.nodeValue.trim() && !rects.some((r) => r.width > 1 && el.getBoundingClientRect().width > 1)) continue;
    const text = /pre|break-spaces/.test(look.whiteSpace) ? node.nodeValue : node.nodeValue.replace(/\s+/g, ' ');
    const href = el.closest('a[href]')?.getAttribute('href'), into = group(el);
    into.runs.push({ text, ...(/italic|oblique/.test(look.fontStyle) && { italic: true }),
      ...(Number(look.fontWeight) >= 600 && { bold: true }), ...(href && { href }) });
    into.rects.push(...rects);
  }
  const kinds = (/** @type {Element} */ on) => /^h[1-6]$/.test(on.localName) ? { kind: 'heading' } : {};
  const list = groups.map(({ on, picture, runs, rects }) => ({
    ...(picture ? { kind: 'picture' } : kinds(on)), text: runs.map((run) => run.text).join(''), runs,
    box: [Math.min(...rects.map((r) => r.left)) + scrollX, Math.min(...rects.map((r) => r.top)) + scrollY,
      Math.max(...rects.map((r) => r.right)) + scrollX, Math.max(...rects.map((r) => r.bottom)) + scrollY],
  })).filter((each) => each.text.trim());
  return list.sort((a, b) => a.box[1] - b.box[1]);
}

/** Every text in the window that is not the page's own words: notes, statuses, panels. @returns {string[]} */
export function said() {
  const canvas = document.querySelector('[data-slot=agility-canvas]'), out = [];
  const notes = '[role=status], [role=alert], [role=note], [role=tooltip], [role=dialog], [role=alertdialog]';
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('script, style, template') || (canvas.contains(el) && !el.closest(notes))) continue;
    if (![...el.childNodes].some((node) => node.nodeType === 3 && node.nodeValue.trim())) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth
      || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    out.push(/** @type {HTMLElement} */ (el).innerText.trim());
  }
  return out.filter(Boolean);
}

/** Where letter `at` of the paragraph that reads `text` is drawn (window coordinates, its left edge), after scrolling
 * it into view, and how wide a letter is on that line on average. Null when no paragraph reads so.
 * @param {string} text @param {number} at */
export function letterAt(text, at) {
  const canvas = document.querySelector('[data-slot=agility-canvas]');
  const flat = (/** @type {string} */ words) => words.replace(/\s+/g, '');
  const on = [...canvas.querySelectorAll('*')].filter((el) => flat(el.textContent) === flat(text)
    && el.checkVisibility()).at(-1);
  if (!on) return null;
  on.scrollIntoView({ block: 'center', behavior: 'instant' });
  const walk = document.createTreeWalker(on, NodeFilter.SHOW_TEXT);
  // Counted in letters that are not spaces, as a line end may be drawn as a space, a break or nothing.
  let left = flat(text.slice(0, at)).length;
  /** @type {Range[]} */ const all = [];
  /** @type {Range | undefined} */ let hit;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) for (let i = 0; i < node.nodeValue.length; i++) {
    if (!node.nodeValue[i].trim()) continue;
    const range = document.createRange();
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    all.push(range);
    if (left-- === 0) hit = range;
  }
  if (!hit) return null;
  const box = hit.getBoundingClientRect(), middle = (box.top + box.bottom) / 2;
  const line = all.map((range) => range.getBoundingClientRect()).filter((r) => r.top < middle && r.bottom > middle);
  const wide = Math.max(...line.map((r) => r.right)) - Math.min(...line.map((r) => r.left));
  const first = canvas.getBoundingClientRect();
  // The line's own words, spaces and all, give the average.
  const words = document.createRange();
  const inLine = all.filter((range) => {
    const r = range.getBoundingClientRect();
    return r.top < middle && r.bottom > middle;
  });
  words.setStart(inLine[0].startContainer, inLine[0].startOffset);
  words.setEnd(inLine[inLine.length - 1].endContainer, inLine[inLine.length - 1].endOffset);
  return { x: box.left, y: middle, inPage: box.left - first.left, letter: wide / words.toString().length };
}

/** Whether the author can go on writing: the keys go to words on the page. */
export function writable() {
  const at = /** @type {HTMLElement} */ (document.activeElement);
  if (!at?.closest('[data-slot=agility-canvas]')) return false;
  if (at.localName === 'textarea') return !(/** @type {HTMLTextAreaElement} */ (at).readOnly);
  const { focusNode } = getSelection();
  return at.isContentEditable && !!focusNode && at.contains(focusNode);
}

/** The saved document's words, block by block in its own order. An empty paragraph counts: a reader sees the gap.
 * @param {{ blocks: any[] }} section @returns {import('./one-text-judge.mjs').Seen[]} */
export function savedWords(section) {
  /** @type {import('./one-text-judge.mjs').Seen[]} */ const out = [];
  const add = (runs, kind) => out.push({ runs, text: tidy(runs.map((run) => run.text).join('')),
    ...(kind && { kind }) });
  const item = (each) => {
    if (typeof each === 'string') { add([{ text: each }]); return; }
    add([{ text: each?.text ?? '' }]);
    for (const child of each?.children ?? []) (child.items ?? []).forEach(item);
  };
  for (const block of section.blocks) {
    const source = block.text ?? block.content;
    if (typeof block.heading === 'string') add([{ text: block.heading }], 'heading');
    else if (block.src) add([{ text: `[picture] ${block.alt ?? ''}` }], 'picture');
    else if (block.items) block.items.forEach(item);
    else if (typeof source === 'object' && source) for (const each of source.blocks ?? []) {
      add((each.content ?? [{ text: each.text ?? '' }]).map(({ text = '', marks = [] }) => ({ text,
        ...(marks.some((m) => ['italic', 'em'].includes(m.type)) && { italic: true }),
        ...(marks.some((m) => ['bold', 'strong'].includes(m.type)) && { bold: true }),
        ...(marks.some((m) => m.href) && { href: marks.find((m) => m.href).href }) })));
    } else add([{ text: String(source ?? '') }]);
  }
  return out;
}
