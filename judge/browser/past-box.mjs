// How far a block's content goes past the bottom of its box. scrollHeight counts the font's whole box, its room for
// accents and tails, so under a tight line height it says "past" of a heading whose letters all show: Iowan Old Style's
// box is 1.365 em tall and an article heading's line 1.18. That much is forgiven, and only when all of this holds:
//   1. every letter's ink is inside the block's bottom, and inside whatever clips it, at the top too,
//   2. letters over the top of a block that clips nothing meet nothing there,
//   3. no other element goes past the box, and
//   4. the fonts' boxes reach as far as scrollHeight does, so nothing else is behind it.
// What can't be told for certain (capitals by style, a shadow, a ::after) stays past the box, as scrollHeight says.

/** px past the box, 0 when only a font's box is. Runs in the browser, sent there as text, so it uses nothing from here.
 * @param {Element} el @param {Window & typeof globalThis} view @returns {number} */
export function pastBelow(el, view) {
  const over = el.scrollHeight - el.clientHeight;
  if (over <= 0) return 0;
  const { document } = view, SLACK = 0.5;
  /** @param {Element} box */
  const inside = (box) => {
    const { top, bottom } = box.getBoundingClientRect(), { offsetHeight } = /** @type {HTMLElement} */ (box);
    return { top: top + box.clientTop, bottom: bottom - (offsetHeight - box.clientTop - box.clientHeight) };
  };
  const plain = (/** @type {Element} */ box) => ['::before', '::after'].every((part) =>
    /^(none|normal)$/.test(view.getComputedStyle(box, part).content));

  /** Where a node can be seen, how far its overflow counts in the block, and the room an underline takes under its
   * line. Null when it can't be told. @param {Node} node */
  const seen = (node) => {
    let top = -view.scrollY, end = inside(el).bottom, low = Infinity, underline = 0;
    for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = view.getComputedStyle(up), size = parseFloat(style.fontSize);
      if (style.clipPath !== 'none' || style.maskImage !== 'none' || style.contentVisibility !== 'visible'
        || /paint|content|strict/.test(style.contain)) return null;
      if (style.textDecorationLine !== 'none') {
        if (/overline/.test(style.textDecorationLine) || style.textDecorationStyle !== 'solid'
          || style.textUnderlinePosition !== 'auto') return null;
        const offset = parseFloat(style.textUnderlineOffset), thick = parseFloat(style.textDecorationThickness);
        underline = Math.max(underline, 1 + (Number.isNaN(offset) ? size * 0.1 : offset) + (thick || size * 0.1));
      }
      if (style.overflowY === 'visible') continue;
      const box = inside(up);
      top = Math.max(top, box.top);
      if (/hidden|clip/.test(style.overflowY)) end = Math.min(end, box.bottom);
      if (up !== el && el.contains(up)) low = Math.min(low, box.bottom);
    }
    return { top, end, low, underline };
  };

  const pen = document.createElement('canvas').getContext('2d');
  if (!pen || !plain(el)) return over;
  let reach = -Infinity, highest = Infinity;
  const walk = document.createTreeWalker(el, 5); // elements and text
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const place = seen(node);
    if (!place) return over;
    if (node.nodeType === 1) {
      const box = /** @type {HTMLElement} */ (node), style = view.getComputedStyle(box);
      if (!plain(box)) return over;
      // An inline element's rectangle is its font's box, unless it is a picture or has padding or a border of its own.
      const edged = parseFloat(style.paddingBottom) || parseFloat(style.borderBottomWidth);
      const font = style.display === 'inline' && !edged
        && !box.closest('svg, math') && !box.matches('img, video, audio, canvas, iframe, object, embed');
      for (const r of box.getClientRects()) {
        if (font) reach = Math.max(reach, Math.min(r.bottom, place.low));
        else if (r.width && r.height && r.bottom > place.end + SLACK) return over;
      }
      continue;
    }
    const range = document.createRange(), said = String(node.nodeValue);
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    if (!rects.length) continue;
    const style = view.getComputedStyle(/** @type {Element} */ (node.parentElement));
    if (style.textTransform !== 'none' || style.fontVariantCaps !== 'normal' || style.fontFeatureSettings !== 'normal'
      || style.fontVariationSettings !== 'normal' || style.textShadow !== 'none'
      || style.writingMode !== 'horizontal-tb' || parseFloat(style.webkitTextStrokeWidth)
      || parseFloat(style.lineHeight) < parseFloat(style.fontSize)) {
      return over;
    }
    pen.font = '1px serif';
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    if (pen.font === '1px serif') return over;
    // The tallest and the deepest letter of the text stand for each of its lines.
    const ink = pen.measureText(said), up = ink.fontBoundingBoxAscent, down = ink.fontBoundingBoxDescent;
    for (const r of rects) {
      // A line whose box isn't this font's was drawn some other way (a first letter, a scaled block).
      if (!(Math.abs(r.height - up - down) <= 1)) return over;
      reach = Math.max(reach, Math.min(r.bottom, place.low));
      if (!said.trim()) continue;
      // Chrome rounds both parts of the font's box, so the letters' line is known from two sides: take the worst.
      const high = Math.min(r.top + up, r.bottom - down) - ink.actualBoundingBoxAscent;
      const deep = Math.max(r.top + up, r.bottom - down) + Math.max(ink.actualBoundingBoxDescent, place.underline);
      if (deep > place.end + SLACK || high < place.top - SLACK) return over;
      highest = Math.min(highest, high);
    }
  }
  const { top, left, right } = el.getBoundingClientRect();
  if (highest < top - SLACK) {
    for (const other of document.body.querySelectorAll('*')) {
      if (other.contains(el) || el.contains(other)) continue;
      for (const r of other.getClientRects()) {
        if (r.width && r.height && r.bottom > highest && r.top < top && r.right > left && r.left < right) return over;
      }
    }
  }
  return reach >= inside(el).bottom + over - 1 ? 0 : over;
}
