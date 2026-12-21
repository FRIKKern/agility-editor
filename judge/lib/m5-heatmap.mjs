// Run both Agility block renderers on each public golden. Compare the ordered tag/text tree and link/media
// attributes to independent Elixir HTML. No CSS, layout, interaction, app-only packs or whole-page claims.
// Show the five upstream CI reports separately from these fresh comparisons. Neither group scores Elixir.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { buildBlockContent } from '../../src/canvas/block-content.js';
import { canvasLabel, displayBlock } from '../../src/canvas/grid.js';
import { blockHtml } from '../../src/canvas/page-render.js';
import { liveReaderBlock } from '../../src/model/reader-words.js';
import { checkReports, PIN } from './m5-pack.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document: doc, DOMParser } = new JSDOM('').window;
const parse = (html) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
const attrs = ['href', 'src', 'alt', 'poster', 'role', 'aria-label', 'open', 'controls'];

/** @param {Node} root */
function tree(root) {
  return [...root.childNodes].filter((n) => n.nodeType === 1 || n.nodeType === 3).map((n) => {
    if (n.nodeType === 3) return n.textContent;
    const el = /** @type {Element} */ (n);
    return [el.localName, attrs.map((key) => el.getAttribute(key)), tree(el)];
  });
}

function compare(type, actual, expected) {
  assert.notEqual(actual, expected, `${type} compared with itself`);
  return isDeepStrictEqual(actual, expected);
}

export function renderChecks(goldens, matches = compare) {
  const canvas = [], reader = [];
  for (const { type, input, expectedHtml } of goldens) {
    const expected = tree(parse(expectedHtml));
    assert.ok(expected.length, `${type} has no reference tree`);
    const check = (root) => ({ type, status: matches(type, tree(root), expected) ? 'pass' : 'fail' });
    const block = { ...structuredClone(input), id: 'sample' };
    const shown = displayBlock(block, {});
    const node = buildBlockContent(doc, shown, undefined, canvasLabel(shown, ''), undefined, ['s', block.id]);
    const shell = doc.createElement('div');
    if (node) shell.append(node);
    canvas.push(check(shell));
    const live = liveReaderBlock({ ...structuredClone(input), id: block.id }, undefined);
    reader.push(check(parse(blockHtml(live, undefined, new Set(), undefined, 's'))));
  }
  return [{ renderer: 'canvas', rows: canvas }, { renderer: 'reader', rows: reader }];
}

const VERIFIED = '🟩 ✓', FAILED = '🟥 ×', UNKNOWN = '⬜ ?', HOST = '⬜ H';

function mark({ via, status, type }, renderer, painted) {
  if (via === 'host-paint' || (renderer === 'editor-canvas' && painted.includes(type))) return HOST;
  if (status === 'pass') return VERIFIED;
  if (status === 'fail' || status === 'missing') return FAILED;
  return UNKNOWN;
}

export function heatmap({ reports, types, goldens, painted }) {
  checkReports(reports, types);
  assert.deepEqual(goldens.map((g) => g.type), types, 'golden inventory');
  const fresh = renderChecks(goldens);
  const upstream = reports.filter((r) => !r.reference);
  const columns = [...fresh, ...upstream].map(({ renderer, rows }) =>
    ({ renderer, cells: new Map(rows.map((row) => [row.type, mark(row, renderer, painted)])) }));
  const table = [
    '## M5 · Public block conformance', '',
    `Agility ran canvas and reader here. The other columns use [Portable Doc CI reports](`
      + `https://github.com/FRIKKern/portable-doc/tree/${PIN}/conformance) at \`${PIN.slice(0, 8)}\`.`,
    'Host paint includes cancelled events whose inline editor inserts the server HTML.',
    'Elixir supplied the goldens and is excluded from scoring.', '',
    'Agility compares tags, text and selected attributes. Upstream editor-canvas and react compare DOM.',
    'Upstream mobile and pdrender variants compare words or native structure.', '',
    `${VERIFIED} Verified · ${FAILED} Failed or missing · ${UNKNOWN} Unverified · ${HOST} Host-painted (unverified)`,
    '',
  ];
  const line = (items) => `| ${items.join(' | ')} |`;
  table.push(line(['Block', ...columns.map((c) => c.renderer)]), line(['---', ...columns.map(() => ':---:')]));
  for (const type of types) table.push(line([type, ...columns.map((c) => c.cells.get(type))]));
  function totals(group) {
    const marks = group.flatMap((c) => [...c.cells.values()]);
    const verified = marks.filter((m) => m === VERIFIED).length;
    const failed = marks.filter((m) => m === FAILED).length;
    return `${verified} verified · ${failed} failed · ${marks.length - verified - failed} unverified`;
  }
  table.push('', `**Agility** — ${totals(columns.slice(0, fresh.length))}`, '',
    `**Upstream CI** — ${totals(columns.slice(fresh.length))}`, '', `**Total** — ${totals(columns)}`, '');
  return table.join('\n');
}
