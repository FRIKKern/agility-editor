// Serialized into the document. Read painted text, then substitute a distinct value for each token
// and finally reproduce the committed fixed H1. Probe the real skin boundary of each renderer.
/** @param {Window & typeof globalThis} view */
export async function measureType(view, levels, probes, fixed) {
  const { document, innerWidth: width } = view;
  await document.fonts.ready;
  const root = document.documentElement;
  const clusters = new Intl.Segmenter('und', { granularity: 'grapheme' });
  const grid = document.querySelector('main [data-section]');
  const editor = grid.closest('bp-agility');
  const skin = /** @type {HTMLElement} */ (grid.closest('[data-agility-page]') ?? editor ?? root);
  const css = (node) => view.getComputedStyle(node);
  const size = (node) => parseFloat(css(node).fontSize);
  const names = levels.map((name) => '--agility-type-' + name);
  const targets = levels.map((tag) => [...grid.querySelectorAll(tag === 'body' ? 'p' : tag)]);
  const vector = () => targets.map((nodes, i) => {
    const px = size(nodes[0]);
    if (nodes.some((el) => size(el) !== px) || (!i && px !== size(grid))) throw new Error('inconsistent ' + levels[i]);
    return px;
  });
  const sizes = vector(), boxes = [];
  for (const cell of grid.children) {
    const block = cell.matches('[data-block]') ? cell : cell.firstElementChild;
    const id = cell.getAttribute('data-block-id') ?? block.getAttribute('data-block');
    const { x, y, width: w, height: h } = block.getBoundingClientRect();
    if (!block.checkVisibility({ visibilityProperty: true, opacityProperty: true })) throw new Error('hidden ' + id);
    const parts = [cell, block, ...block.querySelectorAll('*')];
    const extra = (key) => Math.max(0, ...parts.map((el) => el['scroll' + key] - el['client' + key]));
    boxes.push([id, x, y, w, h, w + extra('Width'), h + extra('Height')]);
  }
  const range = document.createRange();
  let longest = 0;
  for (const node of targets[0]) {
    const lines = new Map(), text = node.firstChild;
    for (const { index, segment } of clusters.segment(text.textContent)) {
      range.setStart(text, index);
      range.setEnd(text, index + segment.length);
      const r = range.getBoundingClientRect();
      if (r.width) lines.set(r.top, (lines.get(r.top) ?? 0) + 1);
    }
    longest = Math.max(longest, ...lines.values());
  }
  const scroll = editor ? Math.max(width, grid.scrollWidth, grid.getBoundingClientRect().right) : root.scrollWidth;
  const row = { width, sizes, longest, boxes, scroll, root: size(root),
    headingCount: targets.slice(1).map((nodes) => nodes.length) };
  if (row.root === 32) return row;
  try {
    names.forEach((name, i) => skin.style.setProperty(name, probes[i] + 'px'));
    const changed = vector();
    names.forEach((name) => skin.style.removeProperty(name));
    skin.style.setProperty('--agility-type-h1', fixed + 'px');
    return { ...row, probes: changed, planted: vector() };
  } finally {
    names.forEach((name) => skin.style.removeProperty(name));
  }
}
