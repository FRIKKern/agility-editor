// A small drawing of each block in "+ Block" (block-palette.js), 16 by 16, in the hand of BarkOS's small icons. The
// line is 1.5 wide, cut flat at its ends and rounded where it turns, and takes the colour of the words beside it.
// Straight lines have their edges on whole or half pixels, so they are sharp; a lone middle line sits at 7.75, not 8.
// Show them at 16 or 32. A drawing says nothing to a screen reader: the words beside it do that.

const SVG = 'http://www.w3.org/2000/svg';
// A box a little wider than high, for columns and the card.
const WIDE = 'M3.5 3.25H12.5A1.75 1.75 0 0 1 14.25 5V11A1.75 1.75 0 0 1 12.5 12.75H3.5A1.75 1.75 0 0 1 1.75 11V5'
  + 'A1.75 1.75 0 0 1 3.5 3.25Z';

/** By block: the line, how far it is turned, and its dots as [x, y, radius].
 * @type {Record<string, { line: string, turn?: number, dots?: number[][] }>} */
const DRAWINGS = {
  // These three are BarkOS's own: image, link and columns.
  image: {
    line: 'M4.5 2.75H11.5A1.75 1.75 0 0 1 13.25 4.5V11.5A1.75 1.75 0 0 1 11.5 13.25H4.5A1.75 1.75 0 0 1 2.75 11.5V4.5'
      + 'A1.75 1.75 0 0 1 4.5 2.75ZM2.75 10.25L5.5 7.5L11.25 13.25',
    dots: [[10, 6, 1]],
  },
  action: {
    line: 'M6.75 5.25H4.75A2.75 2.75 0 0 0 4.75 10.75H6.75M9.25 5.25H11.25A2.75 2.75 0 0 1 11.25 10.75H9.25M5.5 8H10.5',
    turn: -45,
  },
  'three-columns': { line: `${WIDE}M5.75 3.25V12.75M10.25 3.25V12.75` },

  'two-columns': { line: `${WIDE}M7.75 3.25V12.75` },
  heading: { line: 'M3.75 2.5V13.5M12.25 2.5V13.5M3.75 7.75H12.25' },
  paragraph: { line: 'M2.5 3.25H13.5M2.5 6.25H13.5M2.5 9.25H13.5M2.5 12.25H8.5' },
  quote: { line: 'M6 4.25A3.25 3.25 0 0 0 2.75 7.5V11.75H6.25V8.25H2.75M12.5 4.25A3.25 3.25 0 0 0 9.25 7.5V11.75H12.75'
    + 'V8.25H9.25' },
  // A headline, a text and a button under them.
  hero: { line: 'M2 3.25H14M2 6.25H12M4 9.25H8.5A1.25 1.25 0 0 1 9.75 10.5V12A1.25 1.25 0 0 1 8.5 13.25H4'
    + 'A1.25 1.25 0 0 1 2.75 12V10.5A1.25 1.25 0 0 1 4 9.25Z' },
  // Words beside a picture.
  'split-feature': { line: 'M1 4.25H6.5M1 7.75H6.5M1 11.25H4.5M10 3.25H13A1.25 1.25 0 0 1 14.25 4.5V11.5'
    + 'A1.25 1.25 0 0 1 13 12.75H10A1.25 1.25 0 0 1 8.75 11.5V4.5A1.25 1.25 0 0 1 10 3.25Z'
    + 'M8.75 9.75L10.5 8L14.25 11.75' },
  'callout-card': { line: `${WIDE}M4.5 6.25H11.5M4.5 9.75H9` },
  // Three figures, each over its label.
  'metric-strip': { line: [1.75, 6.75, 11.75].map((x) => `M${x} 4.5A1.25 1.25 0 0 1 ${x + 2.5} 4.5V7.5`
    + `A1.25 1.25 0 0 1 ${x} 7.5ZM${x - 0.75} 11.75H${x + 3.25}`).join('') },
  list: { line: 'M6.5 3.25H14M6.5 7.75H14M6.5 12.25H14',
    dots: [[3.25, 3.25, 1.25], [3.25, 7.75, 1.25], [3.25, 12.25, 1.25]] },
  // A question over the field its answer is written in.
  'form-group': { line: 'M1 3.25H9M3 6.75H13A1.25 1.25 0 0 1 14.25 8V11.5A1.25 1.25 0 0 1 13 12.75H3'
    + 'A1.25 1.25 0 0 1 1.75 11.5V8A1.25 1.25 0 0 1 3 6.75ZM4.75 8.5V11' },
};

/** @param {Element} node @param {Record<string, string | number>} values */
function set(node, values) {
  for (const [name, value] of Object.entries(values)) node.setAttribute(name, `${value}`);
  return node;
}

/** The drawing of a block, or null for one that has none. @param {Document} doc @param {string} id */
export function blockDrawing(doc, id) {
  if (!Object.hasOwn(DRAWINGS, id)) return null;
  const { line, turn, dots = [] } = DRAWINGS[id];
  const svg = set(doc.createElementNS(SVG, 'svg'),
    { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false',
      style: 'flex: none; width: 1rem; height: 1rem' });
  svg.append(set(doc.createElementNS(SVG, 'path'), { d: line, fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.5, 'stroke-linecap': 'butt', 'stroke-linejoin': 'round',
    ...(turn && { transform: `rotate(${turn} 8 8)` }) }));
  for (const [cx, cy, r] of dots) {
    svg.append(set(doc.createElementNS(SVG, 'circle'), { cx, cy, r, fill: 'currentColor' }));
  }
  return svg;
}
