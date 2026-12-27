// The dashed 2:1 frame is the editor's own stand-in for a missing picture (../src/canvas/figure.js). An app that draws
// its own scene round a page, or inside the page element, has pictures of its own with role=img: no stylesheet of ours
// reaches them. Read from the three stylesheets as they stand, on markup the renderers draw.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS, renderLive } from '../scripts/lib/dev-live-page.mjs';
import { buildFigure, UNSHOWN } from '../src/canvas/figure.js';
import { SITE_CSS } from '../src/canvas/page-css.js';
import { renderPageShape } from '../src/canvas/page-render.js';

const LAYOUT = readFileSync(new URL('../src/chrome/layout.css', import.meta.url), 'utf8');

/** The whole selector of each rule that gives the 2:1 frame its shape, a nested one joined to those around it.
 * @param {string} css */
function frameRules(css) {
  const found = [], open = /** @type {string[]} */ ([]);
  for (const [, words, mark] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]*)([{};])/g)) {
    if (/^\s*aspect-ratio:\s*2\s*$/.test(words)) found.push(open.join(' '));
    if (mark === '{') open.push(words.trim());
    if (mark === '}') open.pop();
  }
  return found;
}

/** What an app may put in a page: a drawing, a scene and a name for a picture, none of them a missing picture. */
const FOREIGN = '<svg role="img" aria-label="Map"></svg><div role="img" aria-label="Scene"></div>'
  + '<figure><svg role="img" aria-label="Chart"></svg></figure><pre><span role="img" aria-label="Art"></span></pre>'
  + '<figure><div role="img" aria-label="Photo"></div></figure>';
const LONG = 'A'.repeat(90);
const REFUSED = [
  { id: 'bad', type: 'figure', src: 'javascript:x', alt: 'Hill', caption: 'A hill' },
  { id: 'bare', type: 'image', src: 'javascript:x' },
  { id: 'long', type: 'image', src: 'javascript:x', alt: LONG },
  { id: 'locked', type: 'image', src: 'javascript:x', alt: 'Wide', aspect: '16:9' },
  { id: 'many', type: 'gallery', items: [{ src: 'javascript:x', alt: 'One' }, { src: 'javascript:x', alt: 'Two' }] },
];
const PLACES = Object.fromEntries(REFUSED.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, 25] }]));
const section = () => ({ id: 's', type: 'section', blocks: structuredClone(REFUSED), layout: { mode: 'place',
  grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { compact: { cols: 8 }, wide: { cols: 24, ref: true, places: PLACES } } } });

/** Every picture in `root` its one frame rule in `css` reaches, and those it doesn't. @param {string} css
 * @param {Element} root */
function reach(css, root) {
  const rules = frameRules(css);
  equal(rules.length, 1, `one rule draws the frame: ${rules}`);
  const names = (/** @type {boolean} */ hit) => [...root.querySelectorAll('[role=img]')]
    .filter((node) => node.matches(rules[0]) === hit).map((node) => node.getAttribute('aria-label'));
  return { framed: names(true), left: names(false) };
}
const THEIRS = ['Map', 'Scene', 'Chart', 'Art', 'Photo'];
const OURS = [' Hill', '', ` ${LONG}`, ' Wide', ' One', ' Two'].map((alt) => UNSHOWN + alt);

test('a finished page frames each missing picture, and none an app put in the page', () => {
  const page = renderPageShape({ id: 'p', rev: '1', draft: false, updatedAt: null, sections: [section()], fields: [],
    readingOrder: REFUSED.map(({ id }) => id) });
  ok(page.status === 200, JSON.stringify(page.findings));
  const { body } = new JSDOM(page.html).window.document;
  body.querySelector('[data-agility-page]')?.insertAdjacentHTML('afterbegin', FOREIGN);
  deepEqual(reach(page.css, body), { framed: OURS, left: THEIRS });
  deepEqual(frameRules(page.css), frameRules(SITE_CSS));
});

test('/live frames the same ones', () => {
  const { body } = new JSDOM(renderLive({ section: section(), fields: [] }, 'wide', '')).window.document;
  body.querySelector('main[data-live]')?.insertAdjacentHTML('afterbegin', FOREIGN);
  deepEqual(reach(LIVE_CSS, body), { framed: OURS, left: THEIRS });
});

test('the editor frames an empty, a refused and an unloaded picture on the canvas, and nothing else', () => {
  const { window } = new JSDOM('<bp-agility><section data-slot="agility-canvas"></section></bp-agility>');
  const doc = window.document, canvas = /** @type {Element} */ (doc.querySelector('section'));
  const add = (/** @type {any} */ block) => {
    const cell = doc.createElement('div');
    cell.dataset.slot = 'agility-block';
    cell.append(buildFigure(doc, block, undefined));
    canvas.append(cell);
    return cell;
  };
  add({ id: 'none', type: 'image' });
  add(REFUSED[0]);
  add({ id: 'gone', type: 'image', src: '/gone.png', alt: 'Gone' }).querySelector('img')
    ?.dispatchEvent(new window.Event('error'));
  canvas.insertAdjacentHTML('afterend', FOREIGN);
  const { framed, left } = reach(LAYOUT, doc.body);
  equal(framed.length, 3, framed.join('\n'));
  deepEqual(left, THEIRS);
});
