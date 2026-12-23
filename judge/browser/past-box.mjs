// How far a block's content goes past the bottom of its box. scrollHeight counts the font's whole box, its room for
// accents and tails, so under a tight line height it says "past" of a heading whose letters all show: Iowan Old Style's
// box is 1.365 em tall and an article heading's line 1.18. That much is forgiven, and only when all of this holds:
//   1. where something clips, the ink of every line is inside it at the top and bottom, and its line at the sides,
//   2. where nothing does, the ink stays in the block but for a share of the text's size at the bottom, and what
//      stands over the top or the bottom meets nothing there,
//   3. every other element is inside the block and what clips it, and no two parts of the block stand on each other,
//   4. the fonts' boxes reach as far as scrollHeight does, so nothing else is behind it.
// What it knows it can't look into or measure (an open shadow root, a custom element, a ::after, capitals by style, a
// shadow, a list's mark where something clips) stays past the box, as scrollHeight says. It doesn't see a closed root
// on an ordinary element, nor a slanted letter's overhang at the side, and never finds more than scrollHeight does.

/** px past the box, 0 when only a font's box is. Runs in the browser, sent there as text, so it uses nothing from here.
 * @param {Element} el @param {Window & typeof globalThis} view @returns {number} */
export function pastBelow(el, view) {
  const over = el.scrollHeight - el.clientHeight;
  if (over <= 0) return 0;
  // Half a pixel is rounding. A tail may hang 0.06 em under a block that clips nothing: Iowan's hang 0.024 em, and
  // Chrome moves a line by up to a pixel. Closer than 1.15 em, two lines count as doubt.
  const { document } = view, SLACK = 0.5, HANG = 0.06, APART = 1.15;
  const pen = document.createElement('canvas').getContext('2d');
  if (!pen) return over;
  /** @typedef {{ left: number, right: number, top: number, bottom: number }} Sides */
  /** The room inside an element's borders. @param {Element} box @returns {Sides} */
  const inside = (box) => {
    const r = box.getBoundingClientRect(), { offsetHeight, offsetWidth } = /** @type {HTMLElement} */ (box);
    return { left: r.left + box.clientLeft, right: r.right - (offsetWidth - box.clientLeft - box.clientWidth),
      top: r.top + box.clientTop, bottom: r.bottom - (offsetHeight - box.clientTop - box.clientHeight) };
  };
  const letters = (/** @type {CSSStyleDeclaration} */ s) =>
    [s.fontStyle, s.fontWeight, s.fontSize, s.fontFamily, s.lineHeight, s.textTransform].join();
  /** Whether what an element draws is in the page's own nodes and in its own letters. @param {Element} box */
  const plain = (box) => {
    if (box.shadowRoot || box.localName.includes('-')) return false;
    const style = view.getComputedStyle(box), part = (/** @type {string} */ name) => view.getComputedStyle(box, name);
    return style.content === 'normal'
      && ['::before', '::after'].every((name) => /^(none|normal)$/.test(part(name).content))
      && ['::first-line', '::first-letter', ...(style.display === 'list-item' ? ['::marker'] : [])]
        .every((name) => letters(part(name)) === letters(style))
      && (style.display !== 'list-item' || (style.listStyleImage === 'none' && /^[\w-]+$/.test(style.listStyleType)));
  };
  /** The text's measure in an element's font, or null when the canvas may draw it another way.
   * @param {CSSStyleDeclaration} s @param {string} said */
  const measure = (s, said) => {
    const ordinary = [s.fontVariantCaps, s.fontVariantPosition, s.fontVariantAlternates, s.fontFeatureSettings,
      s.fontVariationSettings].every((value) => value === 'normal')
      && [s.textTransform, s.textShadow, s.textEmphasisStyle].every((value) => value === 'none')
      && s.writingMode === 'horizontal-tb' && !parseFloat(s.webkitTextStrokeWidth);
    pen.font = '1px serif';
    if (ordinary) pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    return pen.font === '1px serif' ? null : pen.measureText(said);
  };
  /** Whether a rectangle is this font's box. @param {DOMRect} r @param {TextMetrics} m */
  const isFont = (r, m) => Math.abs(r.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) <= 1;

  /** What clips a node, how far its overflow counts in the block, and the room an underline takes under its line.
   * Null when it can't be told. @param {Node} node */
  const seen = (node) => {
    const room = { left: -view.scrollX, right: Infinity, top: -view.scrollY, bottom: Infinity };
    let low = Infinity, underline = 0;
    for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
      const s = view.getComputedStyle(up), size = parseFloat(s.fontSize);
      if (s.clipPath !== 'none' || s.maskImage !== 'none' || s.contentVisibility !== 'visible'
        || /paint|content|strict/.test(s.contain)) return null;
      if (s.textDecorationLine !== 'none') {
        const offset = s.textUnderlineOffset === 'auto' ? size * 0.1 : Number.parseFloat(s.textUnderlineOffset);
        const thick = s.textDecorationThickness === 'auto' ? size * 0.1 : Number.parseFloat(s.textDecorationThickness);
        if (/overline/.test(s.textDecorationLine) || s.textDecorationStyle !== 'solid'
          || s.textUnderlinePosition !== 'auto' || Number.isNaN(offset + thick)) return null;
        underline = Math.max(underline, 1 + offset + thick);
      }
      const box = inside(up);
      if (s.overflowX !== 'visible') {
        room.left = Math.max(room.left, box.left);
        room.right = Math.min(room.right, box.right);
      }
      if (s.overflowY === 'visible') continue;
      room.top = Math.max(room.top, box.top);
      room.bottom = Math.min(room.bottom, box.bottom);
      if (up !== el && el.contains(up)) low = Math.min(low, box.bottom);
    }
    return { room, low, underline };
  };

  const shut = [document.documentElement, document.body].every((n) => view.getComputedStyle(n).overflowY !== 'visible');
  if (shut || !plain(el)) return over;
  const block = inside(el), outer = el.getBoundingClientRect();
  let reach = -Infinity, highest = Infinity, deepest = -Infinity, closest = Infinity;
  /** @type {(Sides & { node: Node, line: boolean })[]} */ const parts = [];
  const walk = document.createTreeWalker(el, 5); // elements and text
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.nodeType !== 1, box = /** @type {Element} */ (text ? node.parentElement : node);
    const place = seen(node);
    if (!place || (!text && !plain(box))) return over;
    const { room, low, underline } = place, style = view.getComputedStyle(box);
    const beside = (/** @type {DOMRect} */ r) => r.left < room.left - SLACK || r.right > room.right + SLACK;
    if (!text) {
      if (style.display === 'list-item' && style.listStyleType !== 'none'
        && (Number.isFinite(room.right) || Number.isFinite(room.bottom))) return over;
      // An inline element's rectangle is its font's box, unless it is a picture or has padding or a border of its own.
      const edged = parseFloat(style.paddingBottom) || parseFloat(style.borderBottomWidth);
      const inline = style.display === 'inline' && !edged && !box.closest('svg, math')
        && !box.matches('img, video, audio, canvas, iframe, object, embed');
      const font = inline ? measure(style, '') : null;
      for (const r of box.getClientRects()) {
        if (inline) {
          if (!font || !isFont(r, font)) return over;
          reach = Math.max(reach, Math.min(r.bottom, low));
        } else if (r.width && r.height) {
          if (beside(r) || r.top < Math.max(room.top, outer.top) - SLACK
            || r.bottom > Math.min(room.bottom, block.bottom) + SLACK) return over;
          parts.push({ node, line: false, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        }
      }
      continue;
    }
    const range = document.createRange(), said = String(node.nodeValue);
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    if (!rects.length) continue;
    // The tallest and the deepest letter of the text stand for each of its lines.
    const ink = measure(style, said), size = parseFloat(style.fontSize);
    if (!ink) return over;
    const up = ink.fontBoundingBoxAscent, down = ink.fontBoundingBoxDescent;
    for (const r of rects) {
      // A line whose box isn't this font's was drawn some other way (a first letter, a scaled block).
      if (!isFont(r, ink)) return over;
      reach = Math.max(reach, Math.min(r.bottom, low));
      if (!said.trim()) continue;
      const height = parseFloat(style.lineHeight) || r.height, middle = (r.top + r.bottom) / 2;
      closest = Math.min(closest, height / size);
      parts.push({ node, line: true, left: r.left, right: r.right, top: middle - height / 2,
        bottom: middle + height / 2 });
      // Chrome rounds both parts of the font's box, so the letters' line is known from two sides: take the worst.
      const high = Math.min(r.top + up, r.bottom - down) - ink.actualBoundingBoxAscent;
      const deep = Math.max(r.top + up, r.bottom - down) + Math.max(ink.actualBoundingBoxDescent, underline);
      if (beside(r) || high < room.top - SLACK || deep > room.bottom + SLACK
        || deep > block.bottom + SLACK + HANG * size) return over;
      highest = Math.min(highest, high);
      deepest = Math.max(deepest, deep);
    }
  }

  // Two parts of the block stand on each other: lines never do in ordinary text, whose line boxes only touch.
  let lines = 1;
  for (const [i, a] of parts.entries()) {
    for (const b of parts.slice(i + 1)) {
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (a.line && b.line && down < Math.min(a.bottom - a.top, b.bottom - b.top) / 2) lines = 2;
      if (down > 2 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
        && (a.node === b.node || !(a.node.contains(b.node) || b.node.contains(a.node)))) return over;
    }
  }
  if (closest < (lines > 1 ? APART : 1)) return over;

  // What stands over the top or under the bottom of a block that clips nothing meets no other element there.
  /** @type {[number, number][]} */ const outside = [];
  if (highest < outer.top - SLACK) outside.push([highest, outer.top]);
  if (deepest > outer.bottom + SLACK) outside.push([outer.bottom, deepest]);
  for (const other of outside.length ? document.body.querySelectorAll('*') : []) {
    if (other.contains(el) || el.contains(other)) continue;
    for (const r of other.getClientRects()) {
      if (r.width && r.height && r.right > outer.left && r.left < outer.right
        && outside.some(([from, to]) => r.bottom > from && r.top < to)) return over;
    }
  }
  return reach >= block.bottom + over - 1 ? 0 : over;
}
