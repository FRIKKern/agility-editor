// An app may make the page see-through, so that a scene of its own shows behind it while the author writes
// (docs/SDK.md, "A scene behind the page"). What must cover what is under it, or be seen on any scene, then stands on
// --agility-ground. Without that token everything is painted as it was before there was one.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { blockHandle } from '../src/canvas/block-handle.js';
import { frameChosen } from '../src/canvas/chosen-frame.js';
import { holdBlocks } from '../src/canvas/held-blocks.js';
import { cssValue } from '../test-support/css-values.mjs';
import { article, open } from '../test-support/held-article.mjs';
import { colour, ratio, SKINS } from './bark-colour.mjs';

const LAYOUT = readFileSync(new URL('../src/chrome/layout.css', import.meta.url), 'utf8');
const SCHEMES = /** @type {const} */ (['light', 'dark']);
const PAGE = { '--ui-background': 'page', '--ui-muted': 'muted', '--ui-muted-foreground': 'grey',
  '--ui-ring-border': 'ring', '--ui-border': 'border' };
const SCENE = { ...PAGE, '--agility-paper': 'transparent', '--agility-ground': 'ground' };
const SKIN = { ...PAGE, '--agility-paper': 'cream' };

/** A canvas with one picture or text for each id, each in its own row. @param {string[]} ids @param {string} [inner] */
function page(ids, inner = '<p>Words</p>') {
  const { window } = new JSDOM(`<section>${ids.map((id, i) => `<div data-slot="agility-block" data-block-id="${id}"
    data-area="${i + 1},1,${i + 2},9" aria-selected="true">${inner}</div>`).join('')}</section>`);
  const canvas = /** @type {HTMLElement} */ (window.document.querySelector('section'));
  return { window, canvas, blocks: /** @type {HTMLElement[]} */ ([...canvas.children]) };
}
/** What `node` was given for `name`, as it was written. jsdom's own reading drops what it doesn't know.
 * @param {any} style @param {string} name */
const written = (style, name) => new RegExp(`(?:^|;)\\s*${name}:([^;]+)`).exec(style)?.[1].trim() ?? '';

/** The sheet under carried words: its background as the code writes it. */
function carried() {
  const { window, canvas, blocks } = page(['a']), given = /** @type {string[]} */ ([]);
  const proto = Object.getPrototypeOf(canvas.style);
  const old = Object.getOwnPropertyDescriptor(proto, 'background');
  Object.defineProperty(proto, 'background', { configurable: true, get() { return ''; },
    set(value) { if (value !== 'none') given.push(value); } });
  try { holdBlocks(canvas, blocks, false); } finally {
    if (old) Object.defineProperty(proto, 'background', old); else delete proto.background;
    window.close();
  }
  equal(given.length, 1, 'one sheet');
  return given[0];
}

/** Without `article`, so a block can go anywhere, and a frame shows where. */
function free() {
  const section = article(3), { article: _, ...layout } = section.layout;
  return { ...section, layout };
}
/** What shows where a block lands while it is carried in a mounted editor: what it is, and its shadow as it is written.
 * @param {import('node:test').TestContext} t @param {string} id @param {number[]} by how far
 * @param {object} [section] */
async function landing(t, id, [dx, dy], section = article(6)) {
  const { editor, canvas, band, take, move, letGo, shown } = open(t, 6, { page: section });
  const { top, high } = band(id), x = 300, y = top + high - 10;
  editor.select([id]);
  await take(id, x, y);
  await move(x + dx, y + dy);
  const what = shown().split(' ')[0];
  const node = canvas.querySelector(what === 'frame' ? '[data-slot=agility-ghost]' : '[data-landing]')
    ?? editor.querySelector('[data-landing]');
  const edge = written(node?.getAttribute('style'), 'box-shadow');
  await letGo(x, y);
  return { what, edge };
}
/** Each way it is shown, with words in the hand and with a picture: b1 is a text, b2 a picture.
 * @type {[what: string, id: string, by: number[], section?: () => object][]} */
const WAYS = [['line', 'b1', [30, 200]], ['side', 'b1', [100, 30]], ['frame', 'b1', [30, 200], free],
  ['line', 'b2', [30, 200]], ['side', 'b2', [100, 30]], ['frame', 'b2', [120, 200], free]];

test('carried words lie on a solid sheet over a scene', () => {
  const sheet = carried();
  equal(cssValue(sheet, SCENE, 'light'), 'ground');
  equal(cssValue(sheet, SCENE, 'dark'), 'muted');
});

for (const [what, id, by, section] of WAYS) {
  const over = id === 'b2' && what !== 'frame';
  test(`${id === 'b1' ? 'words' : 'a picture'} in the hand: the ${what} where it lands has its edge over a scene`,
    async (t) => {
      const shown = await landing(t, id, by, section?.());
      equal(shown.what, what);
      for (const scheme of SCHEMES) {
        equal(cssValue(shown.edge, SCENE, scheme), '0 0 0 2px ground');
        // Without a scene, as before: the paper where the line lies over the picture, and else none that is seen.
        equal(cssValue(shown.edge, PAGE, scheme), `0 0 0 2px ${over ? 'page' : 'transparent'}`);
        equal(cssValue(shown.edge, SKIN, scheme), `0 0 0 2px ${over ? 'cream' : 'transparent'}`);
      }
    });
}

test('without a scene the sheet is the paper, as before, also where an app has a paper of its own', () => {
  const sheet = carried();
  for (const [tokens, paper] of /** @type {const} */ ([[PAGE, 'page'], [SKIN, 'cream']])) {
    equal(cssValue(sheet, tokens, 'light'), paper);
    equal(cssValue(sheet, tokens, 'dark'), 'muted');
  }
});

/** The shadow each line round what is chosen has. */
function chosenLines() {
  const [, rule] = /\[data-slot=agility-block\]\[aria-selected=true\] \{([\s\S]*?)\n\}/.exec(LAYOUT) ?? [];
  ok(rule, 'the rule for a chosen block');
  const { window, canvas } = page(['a', 'b']);
  frameChosen(canvas);
  const lines = [...canvas.querySelectorAll('[data-slot=agility-chosen]')].map((line) => line.getAttribute('style'));
  window.close();
  ok(lines.length, 'a frame round two chosen together');
  const own = written(rule.split('{')[0], 'box-shadow');
  return { own, rule, over: lines.map((line) => written(line, 'box-shadow')) };
}

/** The dots of the handle, from the lowest: the colour and width of each. */
function dots() {
  const { window, canvas, blocks: [node] } = page(['a'], '<img alt="">');
  blockHandle(canvas, { locked: () => false, chosen: () => [], choose() {}, fields: () => ({}),
    block: () => ({ id: 'a', type: 'image' }) });
  node.dispatchEvent(Object.assign(new window.MouseEvent('pointermove', { bubbles: true, clientX: 5 }),
    { pointerType: 'mouse' }));
  const paths = [...node.querySelectorAll('[data-grip] path')].map((path) => path.getAttribute('style') ?? '');
  window.close();
  ok(paths.length, 'dots');
  return paths.map((style) => [written(style, 'stroke'), Number(written(style, 'stroke-width'))]);
}

test('over a scene, each line round what is chosen and each dot has an edge of the ground', () => {
  const { own, over } = chosenLines(), [under, top] = dots();
  for (const scheme of SCHEMES) {
    for (const edge of [own, ...over]) equal(cssValue(edge, SCENE, scheme), '0 0 0 2px ground');
    equal(cssValue(String(under[0]), SCENE, scheme), 'ground');
  }
  deepEqual(top, ['currentColor', 3], 'the dots lie over their edge');
  ok(under[1] > top[1], 'and it is wider than they are');
});

/** What a browser makes of a shadow: with a token that isn't set, and no other value for it, there is none.
 * src/element/bp-agility.test.mjs sees the same in Chrome. @param {string} edge @param {Record<string, string>} tokens
 * @param {'light' | 'dark'} scheme */
function shadow(edge, tokens, scheme) {
  const value = cssValue(edge, tokens, scheme);
  return value.includes('<--') ? 'none' : value;
}

test('without a scene a chosen block has its line and no shadow at all, and the dots have no edge', () => {
  const { own, over } = chosenLines();
  for (const scheme of SCHEMES) for (const tokens of [PAGE, SKIN]) {
    for (const edge of [own, ...over]) {
      ok(edge, 'a shadow is written');
      equal(shadow(edge, tokens, scheme), 'none');
    }
    deepEqual(dots().map(([ink]) => cssValue(String(ink), tokens, scheme)), ['transparent', 'currentColor']);
  }
});

test('where the line of a chosen block is away, so is its edge: a text that is open, and blocks with one frame', () => {
  // An open text is a textarea, or a box with marks (decision 0018). Both have this slot.
  const [, away] = /\[data-together\]>&,&:has\(\[data-slot\$=y-text\]\)\{([^}]*)\}/.exec(chosenLines().rule) ?? [];
  equal(written(away, 'border-color'), 'transparent');
  equal(written(away, 'box-shadow'), 'none');
});

test('the edge is told from the line and from the dots by 3:1 in every skin, so one of them shows on any scene', () => {
  ok(SKINS.length > 1);
  for (const scheme of SCHEMES) for (const skin of SKINS) {
    for (const ink of ['--ui-ring-border', '--ui-muted-foreground']) {
      const seen = ratio(colour(ink, skin, scheme), colour('--ui-background', skin, scheme));
      ok(seen >= 3, `${skin} ${scheme} ${ink} ${seen}`);
    }
  }
});
