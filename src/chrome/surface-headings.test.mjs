// The Email and Terminal previews as the surface switch opens them: each heading is drawn no larger than the level
// above it, one that takes focus shows the 2px ring every other stop does, and a preview the arrow keys pick is
// brought into view while the status beside the switch says which.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountSurfaceSwitch } from './surface-switch.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
// index.html's own rules (read, never added to a page here: jsdom can't parse their nesting).
const css = /<(style)>([\s\S]*?)<\/\1>/.exec(html)?.[2] ?? '';
const section = {
  id: 'story', type: 'section', blocks: [
    { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
    { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
  ],
};

/** The standalone page's nav, canvas and details. */
function mount() {
  const { window } = new JSDOM('<!doctype html><nav></nav><main><div id="agility-canvas">'
    + '<div data-slot="agility-block" tabindex="0"></div></div></main><div class="details"></div>',
  { pretendToBeVisual: true });
  const doc = window.document;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (doc.querySelector(selector));
  const surfaces = mountSurfaceSwitch($('nav'), $('.details'), $('#agility-canvas'));
  surfaces.sync(section, undefined);
  /** Picks a surface as the switch's arrow keys do: BarkUI's value change, the item keeping focus. */
  const pick = async (/** @type {string} */ value) => {
    const control = $('[data-slot=agility-surface-bar] ui-segmented-control');
    const item = /** @type {HTMLElement} */ (control.querySelector(`[value=${value}]`));
    item.tabIndex = 0; // BarkUI's roving Tab stop
    item.focus();
    control.dispatchEvent(new window.CustomEvent('valuechange', { detail: { value } }));
    await new Promise((done) => setTimeout(done, 0));
  };
  return { window, doc, $, pick };
}

/** The font size a heading is drawn at, in px, from its inline style or the page's rules (jsdom has no cascade). */
function size(/** @type {HTMLElement} */ heading) {
  const inline = heading.style.fontSize;
  if (inline) return parseFloat(inline) * (inline.endsWith('rem') ? 16 : 1);
  if (heading.localName === 'h2' && heading.closest('.panel')) {
    const rule = /\.panel h2 \{ font-size: ([\d.]+)rem/.exec(css);
    return rule ? Number(rule[1]) * 16 : NaN;
  }
  return { h2: 24, h3: 18.72 }[heading.localName] ?? NaN;
}

test('in Email and Terminal, each heading is drawn no larger than the level above it', async () => {
  const { doc, pick } = mount();
  for (const value of ['email', 'tui']) {
    await pick(value);
    const region = /** @type {HTMLElement} */ (doc.getElementById(value === 'email' ? 'mail-preview' : 'tui-preview'));
    const h2 = /** @type {HTMLElement} */ (region.querySelector('h2'));
    const h3s = /** @type {HTMLElement[]} */ ([...region.querySelectorAll('h3')]);
    ok(h3s.some((h3) => h3.textContent === 'Differences from Web'), value);
    for (const h3 of h3s) ok(size(h3) < size(h2), `${value}: "${h3.textContent}" ${size(h3)} under h2 ${size(h2)}`);
  }
});

test('a preview heading that takes focus shows the 2px ring, not the browser’s 1px one', async () => {
  const { doc, pick } = mount();
  await pick('email');
  await pick('tui');
  // The flat rules, read from the text: a 2px solid ring on focus.
  const rings = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector, body]) => selector.includes(':focus-visible') && /outline: 2px solid/.test(body))
    .map(([, selector]) => selector.trim().replaceAll(':focus-visible', ''));
  const ringed = (/** @type {Element} */ node) => rings.some((selector) => {
    try { return node.matches(selector); } catch { return false; }
  });
  const headings = ['mail-preview-heading', 'mail-preview-differences', 'tui-preview-heading',
    'tui-preview-differences'].map((id) => doc.getElementById(id));
  deepEqual(headings.map((heading) => heading?.tabIndex), [-1, -1, -1, -1], 'each takes focus');
  deepEqual(headings.map((heading) => heading && ringed(heading)), [true, true, true, true]);
});

test('the arrow keys bring the chosen preview into view, and the status beside the switch says it', async () => {
  const { window, $, pick } = mount();
  /** @type {number[]} */ const scrolls = [];
  window.scrollBy = (/** @type {ScrollToOptions} */ { top }) => { scrolls.push(Number(top)); };
  Object.defineProperty(window, 'innerHeight', { value: 844 });
  let below = 1400;
  for (const id of ['mail-preview', 'tui-preview']) {
    $(`#${id}`).getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: below, bottom: below + 600 });
  }
  /** @type {string[]} */ const revealed = [];
  $('[data-slot=agility-surface-bar] ui-segmented-control').scrollIntoView = () => { revealed.push('switch'); };
  const status = () => $('[data-slot=agility-surface-status]').textContent;

  await pick('email');
  deepEqual(scrolls, [1400], 'Email, far below the canvas, is brought to the top of the window');
  equal(status(), 'Showing the email.');
  equal($('#mail-preview').hidden, false);
  below = 300;
  await pick('tui');
  deepEqual(scrolls, [1400], 'Terminal already fills the window: nothing moves');
  equal(status(), 'Showing the Terminal view.');
  await pick('web');
  deepEqual(revealed, ['switch'], 'Web brings the switch, with its focus, back');
  equal(status(), 'Showing the Web page.');
});
