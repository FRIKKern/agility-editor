// The app sets one size and line height for each heading level, and the editor and the finished page draw a heading in
// the same (docs/SDK.md, "Heading sizes"). What a value comes to is worked out here from what each of them writes, so
// how a browser paints it isn't seen.
import { deepEqual, equal, match, ok, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { document } from '../test-support/guide-samples.mjs';
import { mountAgilityEditor } from '@agility/editor';
import { renderPageShape } from '../src/canvas/page-render.js';
import { loadSitePath } from '../src/canvas/site-render.js';

const headings = {
  h1: { size: 'clamp(4.875rem, 3.552rem + 5.4286vw, 11rem)', line: 1 },
  h2: { size: 'clamp(2.25rem, 1.5536rem + 2.8571vw, 5rem)', line: 1.05 },
  h3: { size: 'clamp(2rem, 1.5125rem + 2vw, 4rem)', line: 1.1 },
};
/** What they should come to, in px. @type {Record<number, Record<string, number>>} */
const WANTED = { 390: { h1: 78, h2: 36, h3: 32 }, 1440: { h1: 135, h2: 66, h3: 53 } };
const LEVELS = [1, 2, 3, 4, 5, 6];
const words = (/** @type {number} */ level) => `Heading ${level}`;
const title = (/** @type {string} */ id, /** @type {number} */ level) =>
  ({ type: 'heading', id, level, heading: words(level) });
const inside = (/** @type {string} */ id) => LEVELS.map((level) => title(`${id}${level}`, level));
/** Every level on the page, a Hero's title, and every level inside a block that opens, two columns and a card. */
const blocks = [...LEVELS.map((level) => title(`t${level}`, level)), { ...title('hero', 1), tone: 'lead' },
  { ...title('hero2', 2), tone: 'lead' },
  { type: 'expandable', id: 'more', summary: 'More', open: true, blocks: inside('m') },
  { type: 'columns', id: 'side', columns: [{ blocks: inside('a') }, { blocks: inside('b') }] },
  { type: 'card', id: 'card', slots: { title: 'A card', body: inside('c') } }];
const places = (/** @type {number} */ right) =>
  Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, right] }]));
const section = /** @type {any} */ ({ type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
  relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true,
    places: places(25) }, compact: { cols: 8, places: places(9) } } } });
const PAGE = { id: 'home', draft: false, rev: 'r1', updatedAt: null, sections: [section], fields: [],
  readingOrder: blocks.map(({ id }) => id) };
/** @param {any} [options] @returns {any} */
const drawn = (options) => renderPageShape(PAGE, options);
/** @param {any} t @param {any} [options] */
async function editor(t, options = {}) {
  const host = document.body.appendChild(document.createElement('div'));
  t.after(() => host.remove());
  const app = await mountAgilityEditor(host, { section, ...options });
  t.after(app.destroy);
  return { app, canvas: /** @type {HTMLElement} */ (host.querySelector('[data-slot=agility-canvas]')) };
}

/** `value` with each var() in it given its value from `tokens`, or the one it has beside it.
 * @param {string} value @param {Record<string, string>} tokens @returns {string} */
function filled(value, tokens) {
  const from = value.indexOf('var(');
  if (from < 0) return value;
  let to = from + 4;
  for (let depth = 1; depth; to++) depth += value[to] === '(' ? 1 : value[to] === ')' ? -1 : 0;
  const [, name, other = ''] = /^([\w-]+)(?:, (.*))?$/s.exec(value.slice(from + 4, to - 1)) ?? [];
  return filled(value.slice(0, from) + (tokens[name] ?? other) + value.slice(to), tokens);
}
/** The last value of `name` in a style, with its tokens filled in. */
const last = (/** @type {string} */ style, /** @type {string} */ name, /** @type {Record<string, string>} */ tokens) =>
  filled(style.split(/;\s*/).findLast((each) => each.startsWith(`${name}: `))?.slice(name.length + 2) ?? '', tokens);
/** A size in px, in a window `win` px wide, at 16 px text. */
function px(/** @type {string} */ size, /** @type {number} */ win) {
  const sum = size.replace(/([\d.]+)(px|rem|vw)/g, (_, n, unit) =>
    `(${n} * ${{ px: 1, rem: 16, vw: win / 100 }[/** @type {'px'} */ (unit)]})`).replace(/\bcalc\(/g, '(');
  match(sum, /^(?:clamp|min|max|[\d.()*+,/ -])+$/);
  const clamp = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c) =>
    Math.max(a, Math.min(b, c));
  return Function('clamp', 'min', 'max', `return ${sum}`)(clamp, Math.min, Math.max);
}
/** The tokens on the canvas itself. @param {HTMLElement} canvas */
const tokensOf = (canvas) => Object.fromEntries((canvas.getAttribute('style') ?? '').split(/;\s*/)
  .filter((each) => each.startsWith('--')).map((each) => [each.slice(0, each.indexOf(':')),
    each.slice(each.indexOf(':') + 1).trim()]));
/** Each heading in `root`: its level, size and line height. @param {Element} root @param {number} win
 * @param {Record<string, string>} [tokens] */
const looks = (root, win, tokens = {}) => [...root.querySelectorAll('h1, h2, h3')].map((node) => {
  const style = node.getAttribute('style') ?? '';
  return [node.localName, Math.round(px(last(style, 'font-size', tokens), win)),
    Number(last(style, 'line-height', tokens))];
});
const finished = (/** @type {any} */ options) => {
  const root = document.createElement('div');
  root.innerHTML = drawn(options).html;
  return root;
};

for (const width of [390, 1440]) {
  test(`at ${width} px the editor and the finished page have the sizes, also in a card or a column`, async (t) => {
    const page = finished({ headings }), { canvas } = await editor(t, { headings });
    // The author sees this page in a window of another width: canvas-fit.js measures the frame, and jsdom can't.
    canvas.style.setProperty('--agility-vw', `${width / 100}px`);
    const wanted = [1, 2, 3, 1, 2, ...Array(4).fill([1, 2, 3]).flat()].map((level) =>
      [`h${level}`, WANTED[width][`h${level}`], headings[/** @type {'h1'} */ (`h${level}`)].line]);
    deepEqual(looks(page, width), wanted);
    deepEqual(looks(canvas, 1700, tokensOf(canvas)), wanted);
    ok(!/!\s*important/.test(page.innerHTML + canvas.innerHTML));
  });
}

test('the page with test text and a copy of the canvas have the sizes too', async (t) => {
  const { app, canvas } = await editor(t, { headings });
  const preview = /** @type {HTMLElement} */ (app.editor.querySelector('[data-slot=agility-stress-canvas]'));
  for (const node of [preview, /** @type {HTMLElement} */ (canvas.cloneNode(false))])
    for (const level of ['h1', 'h2', 'h3']) for (const part of ['size', 'line'])
      ok(tokensOf(node)[`--agility-${level}-${part}`], `${level} ${part}`);
});

test('a level that is left out keeps its look, and so does a part of one', async (t) => {
  const plain = finished(undefined), some = finished({ headings: { h2: { line: 1.4 }, h5: { size: '20px' } } });
  const style = (/** @type {Element} */ root, /** @type {string} */ id) =>
    root.querySelector(`[data-block=${id}]`)?.getAttribute('style') ?? '';
  for (const id of ['t1', 't3', 't4', 't6', 'hero']) equal(style(some, id), style(plain, id));
  equal(last(style(some, 't2'), 'line-height', {}), '1.4');
  equal(last(style(some, 't2'), 'font-size', {}), last(style(plain, 't2'), 'font-size', {}));
  equal(style(some, 't5'), 'line-height: 1.18; font-size: 20px;');
  // In the editor, with nothing set, each comes to what the finished page has: h5 and h6 what the style sheets say.
  const { canvas } = await editor(t);
  ok(!Object.keys(tokensOf(canvas)).some((name) => /^--agility-h\d/.test(name)));
  const at = (/** @type {string} */ id) =>
    canvas.querySelector(`[data-block-id=${id}] > :is(h1, h2, h3, h4, h5, h6)`)?.getAttribute('style') ?? '';
  for (const id of ['t1', 't2', 't3', 't4']) {
    equal(last(at(id), 'line-height', {}), '1.18');
    match(last(at(id), 'font-size', {}), /^clamp\([\d.]+em, [\d.]+cqi, /);
  }
  equal(last(at('hero'), 'line-height', {}), '1.25');
  deepEqual(['line-height', 'font-size'].map((name) => last(at('t6'), name, {})), ['1.18', 'revert-layer']);
});

test('with nothing set, or nothing in it, the finished page is written as before', () => {
  const { html, css } = drawn();
  deepEqual([drawn({ headings: {} }).html, drawn({ headings: undefined }).html], [html, html]);
  equal(drawn({ headings }).css, css);
  ok(html.includes(' dir="auto" style="line-height: 1.18; font-size: var(--agility-type-h2); '
    + 'font-size: clamp(1.38em, 15cqi, var(--agility-type-h2));">Heading 2</h2>'), html);
  ok(html.includes(' dir="auto" style="line-height: 1.18;">Heading 5</h5>'));
});

const SIZES = ['', ' ', '48', '0px', '-4px', '2em', '50%', '5cqi', '1rem + 2vw', '(1rem + 2vw)', 'calc(1rem + 2)',
  'calc(1px * 1px)', 'calc(1px / 0)', 'clamp(1rem, 2vw)', 'min()', 'calc(1rem', '1rem)', '1px; color: red', '1px}',
  '1px } body { display: none', 'url(https://example.org/x)', 'url("x")', 'expression(alert(1))', 'var(--x)',
  '1px/**/', '1px !important', '"1px"', '1px\\3b', '</style><script>alert(1)</script>', '1px" onclick="x', '80rem',
  `calc(${'1px + '.repeat(60)}1px)`, 48, null, {}, ['48px'], { toString: () => '48px' }];
const LINES = [0, -1, 9, NaN, Infinity, '1.1', '1;}', null];
/** @type {[value: unknown, path: string][]} */
const WRONG = [...SIZES.map((size) => /** @type {[unknown, string]} */ ([{ h1: { size } }, 'headings.h1.size'])),
  ...LINES.map((line) => /** @type {[unknown, string]} */ ([{ h2: { line } }, 'headings.h2.line'])),
  [{ h1: {} }, 'headings.h1'], [{ h1: '48px' }, 'headings.h1'], [{ h1: { size: '48px', color: 'red' } }, 'headings.h1'],
  [{ h7: { size: '48px' } }, 'headings'], [{ 'h1{}': { size: '48px' } }, 'headings'], [null, 'headings'],
  ['48px', 'headings'], [[], 'headings'], [{ get h1() { throw new Error('read'); } }, 'headings'],
  [new Proxy({}, { ownKeys() { throw new Error('read'); } }), 'headings']];

test('a wrong value is refused in plain words, and no part of it comes out', async (t) => {
  for (const [value, path] of WRONG) {
    const { status, html, css, findings } = drawn({ headings: value });
    deepEqual([status, html, css, findings.length, findings[0].path], [500, undefined, undefined, 1, path]);
    match(findings[0].message, /^should be an? /);
    const host = document.body.appendChild(document.createElement('div'));
    t.after(() => host.remove());
    await rejects(mountAgilityEditor(host, /** @type {any} */ ({ section, headings: value })),
      { name: 'TypeError', message: `\`${path}\` ${findings[0].message}.` });
    equal(host.children.length, 0);
  }
  // The options' own getter isn't run either, and isn't left out in silence.
  const lazy = { get headings() { throw new Error('read'); } };
  deepEqual([drawn(lazy).status, drawn(lazy).findings[0].path], [500, 'headings']);
  equal(new Set(WRONG.map(([value]) => drawn({ headings: value }).findings[0].message)).size, 4);
});

test('sizes that can be written in other ways are written out in one', () => {
  const size = (/** @type {string} */ given) => {
    const heading = finished({ headings: { h5: { size: given } } }).querySelector('[data-block=t5]');
    return last(heading?.getAttribute('style') ?? '', 'font-size', {});
  };
  equal(size('  48px '), '48px');
  equal(size('calc( 1rem+2px )'), 'calc(1rem + 2px)');
  equal(size('calc(2 * (1rem - -2px) / 4)'), 'calc(2 * (1rem - -2px) / 4)');
  equal(px(size('max(20px, min(5vw, 3rem))'), 390), 20);
  equal(px(size('5vw'), 1440), 72);
  equal(px(size('calc(10vw / 2 - 1px)'), 400), 19);
});

test('a site gives them on, and says why it can’t', async () => {
  const site = { type: 'site', id: 'site', baseUrl: 'https://site.example',
    pages: [{ id: 'home', path: '/', title: 'Home', sections: [section] }] };
  const plain = await loadSitePath(site, '/'), sized = await loadSitePath(site, '/', { headings });
  equal(plain.status, 200);
  equal(plain.body, drawn().html);
  equal(sized.body, drawn({ headings }).html);
  ok(sized.body !== plain.body);
  const wrong = await loadSitePath(site, '/', { headings: /** @type {any} */ ({ h1: { size: '1px;}' } }) });
  equal(wrong.status, 500);
  match(wrong.body, /^Agility page not drawn \(500\): headings\.h1\.size: should be a length/);
  ok(!wrong.body.includes(';}'));
  const lazy = await loadSitePath(site, '/', { get headings() { return headings; } });
  match(lazy.body, /^Agility page not drawn \(500\): headings: should be an object/);
});
