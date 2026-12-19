// Serialized into the served document by DevTools. No extra elements or alternate skins.
/** @param {Window & typeof globalThis} view */
export async function measureReader(view, levels, probes, fixed, longestLine) {
  const { document, innerWidth: width } = view;
  await document.fonts.ready;
  const root = document.documentElement, body = document.body;
  const main = document.querySelector('main[data-live]');
  const blocks = Array.from(main.querySelectorAll('[data-slot=agility-canvas] [data-block]'));
  const css = (el) => view.getComputedStyle(el);
  const size = (el) => parseFloat(css(el).fontSize);
  const tokens = levels.map((key) => '--agility-type-' + key);
  const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule) => rule instanceof view.CSSStyleRule && rule.selectorText === ':root[data-skin="neutral"]');
  for (const name of tokens) {
    const value = css(root).getPropertyValue(name).trim();
    if (!value || !rules.some((rule) => rule['style'].getPropertyValue(name).trim() === value)) {
      throw new Error(name + ' missing from served skin');
    }
  }
  const ids = blocks.map((block) => block.getAttribute('data-block'));
  const headings = Array.from(main.querySelectorAll('h1,h2,h3,h4'));
  const common = {
    width, ids, skin: root.dataset.skin, root: size(root), body: size(body), scroll: root.scrollWidth,
    dark: view.matchMedia('(prefers-color-scheme: dark)').matches,
    headings: headings.map((el) => [el.getAttribute('data-block'), el.localName, el.textContent]),
  };
  const boxes = blocks.map((block) => {
    const id = block.getAttribute('data-block');
    const box = block.closest('figure') ?? block;
    if (!block.checkVisibility({ opacityProperty: true, visibilityProperty: true })) throw new Error('hidden ' + id);
    const { x, y, width: w, height: h } = box.getBoundingClientRect();
    const parts = [box.parentElement, box, ...box.querySelectorAll('*')];
    const extra = (axis) => Math.max(0, ...parts.map((el) => el['scroll' + axis] - el['client' + axis]));
    return [id, x, y, w, h, w + extra('Width'), h + extra('Height')];
  });

  const longest = longestLine(view, main);

  // A metric's number is display type. Its label, list items, captions and quotes are body text.
  const prose = Array.from(main.querySelectorAll('p,li,figcaption'))
    .filter((el) => !el.matches('p[style*="font-variant-numeric"]'));
  const read = () => ({
    body: size(body), main: size(main), headings: headings.map(size),
    prose: prose.map((el) => [el.closest('[data-block]')?.getAttribute('data-block'), size(el)]),
  });
  const sizes = read();
  if (common.root === 32) {
    if (sizes.main !== 32 || sizes.headings.some((n) => n < 32) || sizes.prose.some(([, n]) => Number(n) < 32)) {
      throw new Error('200% text did not reach the reader');
    }
    return { ...common, boxes, longest };
  }
  try {
    tokens.forEach((name, i) => root.style.setProperty(name, probes[i] + 'px'));
    const changed = read();
    tokens.forEach((name) => root.style.removeProperty(name));
    root.style.setProperty('--agility-type-h1', fixed + 'px');
    return { ...common, boxes, longest, sizes, changed, planted: read() };
  } finally {
    tokens.forEach((name) => root.style.removeProperty(name));
  }
}

/** @param {Window & typeof globalThis} view @param {Element} main */
export function longestLine(view, main, lengths = []) {
  const { document } = view;
  // Count rendered characters on each line, including spaces and inline runs. Group by containing
  // paragraph, list item or caption and actual line top, so adjacent columns never count as a single line.
  const lines = new Map(), range = document.createRange();
  const walker = document.createTreeWalker(main, view.NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode, parent = text.parentElement.closest('p,li,figcaption');
    if (!parent) continue;
    const counts = lines.get(parent) ?? new Map();
    lines.set(parent, counts);
    let offset = 0;
    for (const char of text.textContent) {
      range.setStart(text, offset);
      offset += char.length;
      range.setEnd(text, offset);
      const rect = range.getBoundingClientRect();
      if (rect.width > 0) counts.set(rect.top, (counts.get(rect.top) ?? 0) + 1);
    }
  }
  for (const counts of lines.values()) for (const count of counts.values()) lengths.push(count);
  return Math.max(0, ...lengths);
}
