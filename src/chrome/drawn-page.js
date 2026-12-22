// A stored page as readers get it, drawn by the code the live page uses (canvas/page-render.js) and read back: the
// words, pictures and links of each block, and where it stands on wide and small screens. What readers don't get isn't
// in the drawing, so it can't be read here. Needs no browser: the markup is our own, whole and escaped.
import { renderPageShape } from '../canvas/page-render.js';
import { pageOf } from './barkpark-published.js';

/** @typedef {{ tag: string, attrs: Record<string, string>, kids: (Node | string)[] }} Node */
/** `at` holds, for each screen, where a block stands (columns, rows, depth) and how its picture is cut.
 * @typedef {{ cols: string, rows: [number, number], depth: string, crop: string }} Spot */
/** `look` and `plain` are its markup, the last without where its pictures and links go.
 * @typedef {{ words: string, look: string, plain: string, pictures: string[], links: string[],
 *   at: Record<string, Spot | undefined> }} DrawnBlock */
/** @typedef {{ look: string, words: string, blocks: Map<string, DrawnBlock> }} DrawnSection */

export const SCREENS = Object.freeze(['wide', 'compact']);
const TOKEN = /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z][\w:-]*(?:="[^"]*")?)*)\s*\/?>|[^<]+/gi;
const ATTR = /([a-z][\w:-]*)(?:="([^"]*)")?/gi;
const VOID = new Set(['img', 'br', 'hr', 'input', 'source', 'track', 'col', 'wbr']);
/** What starts a line of its own. */
const LINES = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'figure', 'figcaption', 'tr',
  'td', 'th', 'table', 'dt', 'dd', 'blockquote', 'footer', 'summary', 'details', 'section', 'nav', 'form', 'label',
  'fieldset', 'legend', 'option', 'button', 'br', 'pre', 'aside', 'article', 'header', 'cite']);
/** Names that only tie the markup together. */
const TIES = /^(?:id|for|name|data-block|data-agility-child|data-print|aria-(?:labelledby|describedby|controls))$/;
const CHARS = /** @type {Record<string, string>} */ ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"',
  '&#39;': "'" });
const plainText = (/** @type {string} */ text) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (one) => CHARS[one]);

/** @param {string} html @returns {Node} */
function read(html) {
  /** @type {Node} */ const root = { tag: '', attrs: {}, kids: [] };
  const open = [root];
  for (const [text, close, tag, attrs] of html.matchAll(TOKEN)) {
    const into = /** @type {Node} */ (open.at(-1));
    if (!tag) into.kids.push(plainText(text));
    else if (close) open.pop();
    else {
      /** @type {Node} */ const node = { tag: tag.toLowerCase(), attrs: {}, kids: [] };
      for (const [, name, value = ''] of attrs.matchAll(ATTR)) node.attrs[name] = plainText(value);
      into.kids.push(node);
      if (!VOID.has(node.tag)) open.push(node);
    }
  }
  return root;
}
/** @param {Node} node @returns {Node[]} */
const inside = (node) => [node, ...node.kids.flatMap((kid) => typeof kid === 'string' ? [] : inside(kid))];

/** The words a reader sees or hears, a line for each part. @param {Node | string} node @returns {string} */
function wordsOf(node) {
  if (typeof node === 'string') return node;
  const { tag, attrs, kids } = node;
  if (tag === 'img') return `\n${attrs.alt ?? ''}\n`;
  const words = kids.map(wordsOf).join('') + (attrs.placeholder ? `\n${attrs.placeholder}\n` : '');
  return LINES.has(tag) ? `\n${words}\n` : words;
}
const tidy = (/** @type {string} */ words) => words.split('\n').map((line) => line.replace(/\s+/g, ' ').trim())
  .filter(Boolean).join('\n');
/** The markup without the names that tie it together. @param {Node | string} node @param {boolean} [plain] without
 * where pictures and links go @returns {string} */
function markup(node, plain) {
  if (typeof node === 'string') return JSON.stringify(node);
  const attrs = Object.entries(node.attrs).filter(([name]) => !TIES.test(name)
    && !(plain && /^(?:src|href|alt|aria-label)$/.test(name)));
  return `<${node.tag} ${JSON.stringify(attrs)}>${node.kids.map((kid) => markup(kid, plain)).join('')}</>`;
}

/** The rules the drawing gives a section and its blocks on one screen. @param {string} css @param {string} at */
function rulesOf(css, at) {
  const scope = `[data-agility-page] > [data-agility-at="${at}"]`;
  let cols = 1, look = '';
  /** @type {Map<number, { area: number[], depth: string, crop: string }>} */ const items = new Map();
  for (const rule of css.split('\n')) {
    if (!rule.startsWith(scope)) continue;
    const [, item, , body] = /^(?: > :nth-child\((\d+)\)( > figure > img)?)?\{(.*)\}$/.exec(rule.slice(scope.length))
      ?? [];
    const columns = /^--agility-cols:(\d+)$/.exec(body);
    if (columns) cols = Number(columns[1]);
    else if (item === undefined) look += body ?? rule;
    else {
      const n = Number(item), known = items.get(n) ?? { area: [1, 1, 1, 1], depth: '', crop: '' };
      const area = /^grid-area:(\d+)\/(\d+)\/(\d+)\/(\d+);z-index:(.*)$/.exec(body);
      items.set(n, area ? { ...known, area: area.slice(1, 5).map(Number), depth: area[5] } : { ...known, crop: body });
    }
  }
  return { look, spot(/** @type {number} */ n) {
    const item = items.get(n);
    if (!item) return undefined;
    const [top, left, bottom, right] = item.area;
    const part = (/** @type {number} */ line) => ((line - 1) / cols).toFixed(4);
    return { cols: `${part(left)}-${part(right)}`, rows: /** @type {[number, number]} */ ([top, bottom]),
      depth: item.depth, crop: item.crop };
  } };
}

/** What readers get from a stored page: its sections by their ids, in the order they are drawn. Null when the live
 * page can't be drawn from it. @param {import('./barkpark-published.js').Version} version
 * @returns {Map<string, DrawnSection> | null} */
export function drawnPage(version) {
  const page = pageOf(version);
  const [wide, compact] = SCREENS.map((frame) => renderPageShape(page, { frame }));
  if (wide.status !== 200 || compact.status !== 200) return null;
  const sheets = { wide: wide.css, compact: compact.css };
  /** @type {Map<string, DrawnSection>} */ const out = new Map();
  for (const node of inside(read(wide.html))) {
    if (node.attrs['data-section'] === undefined) continue;
    const stored = /** @type {any[]} */ (page.sections).find(({ id }) => id === node.attrs['data-section']);
    const at = node.attrs['data-agility-at'];
    /** @type {Map<string, DrawnBlock>} */ const blocks = new Map();
    const rules = SCREENS.map((name) => rulesOf(at === undefined ? '' : sheets[name], at));
    const cells = at === undefined ? [] : node.kids.filter((kid) => typeof kid !== 'string');
    cells.forEach((cell, i) => {
      const [inner] = cell.kids;
      if (inner === undefined) return;
      const parts = inside(cell);
      blocks.set(stored.blocks[i].id, { words: tidy(wordsOf(cell)), look: markup(cell), plain: markup(cell, true),
        pictures: parts.filter(({ tag }) => tag === 'img').map(({ attrs }) => attrs.src),
        links: parts.filter(({ tag, attrs }) => tag === 'a' && attrs.href !== undefined).map(({ attrs }) => attrs.href),
        at: Object.fromEntries(SCREENS.map((name, n) => [name, rules[n].spot(i + 1)])) });
    });
    const { 'data-section': _section, 'data-agility-at': _at, id: _id, ...attrs } = node.attrs;
    out.set(node.attrs['data-section'], { blocks, words: at === undefined ? tidy(wordsOf(node)) : '',
      look: `${JSON.stringify(attrs)}${rules.map(({ look }) => look).join('|')}` });
  }
  return out;
}
/** Which rows the blocks `ids` take, counted among themselves. Rows are as tall as what is in them, so empty rows and
 * the numbers of the rest show nothing. @param {Map<string, DrawnBlock>} blocks @param {string} screen
 * @param {string[]} [ids] @returns {Map<string, string>} */
export function rowsTaken(blocks, screen, ids = [...blocks.keys()]) {
  const all = ids.map((id) => blocks.get(id)?.at[screen]?.rows ?? [0, 0]);
  const lines = [...new Set(all.flat())].sort((a, b) => a - b);
  return new Map(ids.map((id, i) => [id, all[i].map((line) => lines.indexOf(line)).join('-')]));
}
/** Everything that readers get, as one text to compare. @param {Map<string, DrawnSection> | null} drawn */
export const asText = (drawn) => drawn && JSON.stringify([...drawn].map(([id, { blocks, look, words }]) => {
  const rows = SCREENS.map((screen) => [...rowsTaken(blocks, screen).values()]);
  return [id, look, words, rows, [...blocks].map(([key, block]) => [key, block.look, SCREENS.map((screen) => {
    const { cols, depth, crop } = block.at[screen] ?? {};
    return [cols, depth, crop];
  })])];
}));
