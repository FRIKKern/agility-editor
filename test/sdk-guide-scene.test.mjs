// "A scene behind the page" in docs/SDK.md, run as it is written: the markup, the rules and the sample, round an editor
// that is mounted in it. What a browser paints isn't seen here. jsdom can't read the nested rules in layout.css, so its
// rule for the element's own ground and ink is taken from it.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { document, guide, run, window } from '../test-support/guide-samples.mjs';
import { mountAgilityEditor } from '@agility/editor';
import { renderPageShape } from '../src/canvas/page-render.js';
import { PAPER } from '../src/canvas/prose.js';
import { files } from '../scripts/lib/files.mjs';
import { cssValue } from '../test-support/css-values.mjs';
import { colour, ratio, SKINS } from './bark-colour.mjs';

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const part = /## A scene behind the page\n([\s\S]*?)\n## /.exec(guide)?.[1] ?? '';
const code = (/** @type {string} */ kind) => new RegExp(`\`\`\`${kind}\\n([\\s\\S]*?)\`\`\``).exec(part)?.[1] ?? '';
const HTML = code('html'), CSS = code('css');
const section = { type: 'section', id: 's1', blocks: [{ id: 'p1', type: 'paragraph', text: 'Take the first boat.' }],
  layout: { mode: 'place', article: true, relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: { p1: { area: [1, 5, 2, 21] } } }, compact: { cols: 8 } } } };

/** The guide's page with an editor in it, by the guide's own sample. @param {any} t @param {(ev: any) => void} move */
async function mounted(t, move) {
  ok(HTML && CSS, 'the guide has the markup and the rules');
  const layout = read('src/chrome/layout.css');
  const own = /bp-agility\{\s*--editor-unit[^}]*?(background:[^;]+;color:[^;]+;)/.exec(layout)?.[1];
  ok(own, 'the ground and the ink of the element');
  document.head.innerHTML = `<style>bp-agility { ${own} }</style><style>${CSS}</style>`;
  document.body.innerHTML = HTML;
  const [container, scene] = ['main', '.scene'].map((name) => document.querySelector(name));
  const { app } = await run(['scene'], { mountAgilityEditor, container, scene, section, fields: [], values: {},
    moveScene: move }, 'app');
  t.after(() => { app.destroy(); document.head.innerHTML = document.body.innerHTML = ''; });
  return { app, container, scene, page: /** @type {Element} */ (document.querySelector('.page')) };
}

test('the rules open the element and the canvas, and the panels and the bar get a ground', async (t) => {
  const { app, page, scene } = await mounted(t, () => {});
  const css = (/** @type {any} */ node) => window.getComputedStyle(node), clear = 'rgba(0, 0, 0, 0)';
  equal(css(app.editor).backgroundColor, clear);
  equal(css(app.editor).getPropertyValue('--agility-ground'), 'var(--ui-background)');
  const paper = css(page).getPropertyValue('--agility-paper').trim();
  equal(paper, 'transparent');
  const canvas = app.editor.querySelector('[data-slot=agility-canvas]');
  ok(canvas, 'a canvas');
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    equal(cssValue(PAPER, { '--agility-paper': paper, '--ui-background': 'page' }, scheme), 'transparent');
  }
  const beside = [...app.editor.parentElement.children].filter((node) => node !== app.editor);
  ok(beside.length, 'panels beside the page');
  const bar = app.editor.querySelector('[data-slot=agility-bar]');
  ok(bar, 'the bar');
  for (const node of [...beside, bar]) equal(css(node).background, 'var(--ui-background)', node.outerHTML.slice(0, 80));
  equal(css(scene).zIndex, '-1');
  equal(css(page).isolation, 'isolate');
});

const BODY = /:where\(body\) (\{[^}]*\})/.exec(read('node_modules/@barkpark/barkui/css/base.css'))?.[1];
const TOKENS = { '--ui-background': '--ui-background', '--ui-foreground': '--ui-foreground',
  '--agility-paper': 'transparent' };

/** What `node` has for `name`: from the nearest element that is given one, in the scheme of that element, as a browser
 * hands it down. jsdom can't work out light-dark(). @param {Element} node @param {'color' | 'background'} name
 * @param {'light' | 'dark'} system */
function given(node, name, system) {
  const rules = [...document.styleSheets].flatMap(({ cssRules }) => /** @type {any[]} */ ([...cssRules]))
    .filter((rule) => rule.selectorText && rule.style?.getPropertyValue(name));
  for (let at = /** @type {Element | null} */ (node); at; at = at.parentElement) {
    const own = new RegExp(`(?:^|;)\\s*${name}:([^;]+)`).exec(at.getAttribute('style') ?? '')?.[1];
    const last = rules.filter((rule) => at?.matches(rule.selectorText)).at(-1)?.style.getPropertyValue(name);
    const set = at.closest('[data-color-scheme]')?.getAttribute('data-color-scheme');
    const scheme = set === 'light' || set === 'dark' ? set : system;
    const value = cssValue((own ?? last ?? 'inherit').trim(), TOKENS, scheme);
    if (!['inherit', 'transparent', 'none'].includes(value)) return { value, scheme };
    // Under the page's own element lies the scene, with its veil.
    if (name === 'background' && at.matches('.page')) return { value: 'scene', scheme };
  }
  throw new Error(`no ${name}`);
}

/** The least contrast of the words in `node`, in every skin and over any scene.
 * @param {Element} node @param {'light' | 'dark'} system */
function least(node, system) {
  const ink = given(node, 'color', system), ground = given(node, 'background', system);
  const [, paint = '', veil = ''] = /::after \{[^}]*background: var\((--[\w-]+)\); opacity: ([\d.]+)/.exec(CSS) ?? [];
  const [name, part] = ground.value === 'scene' ? [paint, Number(veil)] : [ground.value, 1];
  return Math.min(...SKINS.flatMap((skin) => Array.from({ length: 8 }, (_, scene) => ratio(
    colour(ink.value, skin, ink.scheme), colour(name, skin, ground.scheme)
      .map((/** @type {number} */ each, /** @type {number} */ i) => each * part + (scene >> i & 1) * (1 - part))))));
}
/** The elements in `root` that have words of their own. @param {Element} root */
const worded = (root) => [root, ...root.querySelectorAll('*')].filter((node) => !node.matches('style, script')
  && [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent?.trim()));

const BOTH = /** @type {const} */ (['light', 'dark']);
for (const scheme of BOTH) for (const system of BOTH) {
  test(`a ${scheme} page on a ${system} system: the ink can be read in the editor, beside it and on the finished page`,
    async (t) => {
      const { app, page } = await mounted(t, () => {});
      const first = (/** @type {string} */ css) =>
        document.head.insertAdjacentHTML('afterbegin', `<style>${css}</style>`);
      const readable = (/** @type {string} */ where, /** @type {Element[]} */ nodes) => {
        ok(nodes.length, `words ${where}`);
        for (const node of nodes) {
          const seen = least(node, system);
          ok(seen >= 7, `${where}: ${seen} ${node.outerHTML.slice(0, 120)}`);
        }
      };
      ok(BODY, 'the rule for the body');
      first(`body ${BODY}`);
      page.setAttribute('data-color-scheme', scheme);
      app.editor.scheme = scheme;
      readable('in the editor', worded(app.editor.querySelector('[data-block-id=p1]')));
      readable('in the panels', [...app.editor.parentElement.children].filter((node) => node !== app.editor)
        .flatMap(worded));
      const drawn = renderPageShape({ id: 'home', draft: false, rev: 'r1', updatedAt: null, sections: [section],
        fields: [], readingOrder: ['p1'] });
      ok('html' in drawn, JSON.stringify(drawn));
      first(drawn.css);
      const finished = page.appendChild(document.createElement('div'));
      finished.innerHTML = drawn.html;
      readable('on the finished page', worded(finished));
    });
}

test('the sample gives the editor its scheme, and the scene hears no key from the editor', async (t) => {
  const heard = /** @type {string[]} */ ([]);
  const { app, container, scene, page } = await mounted(t, (ev) => heard.push(ev.key));
  equal(app.editor.getAttribute('data-color-scheme'), 'dark');
  equal(page.getAttribute('data-color-scheme'), 'dark');
  equal(scene.inert, true);
  const press = (/** @type {Element} */ node, /** @type {string} */ key) =>
    node.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
  press(app.editor.querySelector('[data-block-id=p1]'), 'a');
  press(container, 'b');
  press(document.body, 'c');
  deepEqual(heard, ['c']);
});

test('each token, slot and element the rules name is one the editor uses', () => {
  const root = new URL('..', import.meta.url).pathname;
  const source = files(root).filter((path) => /^src\/.*\.(js|css)$/.test(path) && !path.includes('.test.')).map(read)
    .join('\n');
  const names = [...new Set(CSS.match(/--agility-[\w-]+|(?<=data-slot=)[\w-]+|bp-[\w-]+/g))];
  deepEqual(names.sort(), ['--agility-ground', '--agility-paper', 'agility-bar', 'agility-workspace',
    'bp-agility']);
  for (const name of names) ok(source.includes(name.startsWith('--') ? `var(${name}` : `'${name}'`), name);
});

test('the numbers for the veil hold over any scene in every skin', () => {
  const words = part.replace(/\s+/g, ' ');
  match(words, /7:1 with an opacity of 0\.69 in light and 0\.8 in dark, and 4\.5:1 with 0\.55 and 0\.67\./);
  match(words, /they keep 5\.5:1 in light and 6:1 in dark at 0\.8\./);
  match(CSS, /opacity: 0\.8;/);
  const pale = /--ink: var\((--[\w-]+)/.exec(read('src/canvas/prose.js'))?.[1] ?? '';
  /** @type {[string, 'light' | 'dark', number, number][]} */ const said = [
    ['--ui-foreground', 'light', 0.69, 7], ['--ui-foreground', 'dark', 0.8, 7], ['--ui-foreground', 'light', 0.55, 4.5],
    ['--ui-foreground', 'dark', 0.67, 4.5], [pale, 'light', 0.8, 5.5], [pale, 'dark', 0.8, 6]];
  // Each channel of the ink is on one side of what is under it, so the worst scene has every channel full or empty.
  for (const [name, scheme, veil, least] of said) for (const skin of SKINS) for (let scene = 0; scene < 8; scene++) {
    const under = colour('--ui-background', skin, scheme)
      .map((/** @type {number} */ part, /** @type {number} */ i) => part * veil + (scene >> i & 1) * (1 - veil));
    const seen = ratio(colour(name, skin, scheme), under);
    ok(seen >= least, `${name} ${skin} ${scheme} ${veil}: ${seen}`);
  }
});
