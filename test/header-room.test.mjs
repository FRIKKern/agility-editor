// The standalone header is one row of controls: what you make to the left, what you end with to the right. On a
// phone it is two rows, and Live page is in More, as in any window too narrow for one row. What the switches already
// show is read out and not drawn. The surface switch wraps in a narrow window.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { mountHeader, mountMore } from '../src/chrome/standalone-header.js';

const PAGE = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

/** A window `width` × `height` px whose text is `em` px: media queries count em in the browser's text size. */
function open({ width, height, em }) {
  const { window } = new JSDOM(PAGE);
  /** @type {Map<string, EventTarget & { matches: boolean }>} */ const asked = new Map();
  const fits = (/** @type {number} */ w, /** @type {number} */ h, /** @type {string} */ query) => {
    const parts = [...query.matchAll(/\((width|height) (<|>=) ([\d.]+)(px|em)\)/g)];
    assert.ok(parts.length, `a query the test can read: ${query}`);
    return parts.every(([, side, op, n, unit]) => {
      const size = side === 'width' ? w : h;
      const limit = Number(n) * (unit === 'em' ? em : 1);
      return op === '<' ? size < limit : size >= limit;
    });
  };
  Object.assign(window, { matchMedia: (/** @type {string} */ query) => {
    const media = Object.assign(new window.EventTarget(), { matches: fits(width, height, query), media: query });
    asked.set(query, media);
    return media;
  } });
  /** Resizes the window, or changes its text size, and tells every query that changed. */
  const resize = (/** @type {{ width: number, height: number, em: number }} */ next) => {
    em = next.em;
    for (const [query, media] of asked) {
      const matches = fits(next.width, next.height, query);
      if (matches !== media.matches) { media.matches = matches; media.dispatchEvent(new window.Event('change')); }
    }
  };
  const doc = window.document;
  const editor = doc.createElement('div');
  editor.innerHTML = '<div data-slot="agility-bar"></div><div data-slot="agility-publish">'
    + '<ui-button><button data-slot="button">'
    + 'Publish request</button></ui-button><small>Run Check page first</small></div>';
  mountMore(doc);
  const nav = doc.querySelector('.top nav');
  // The surface switch and its status line, as the surface bar puts them in the nav before the header lays it out.
  nav?.insertAdjacentHTML('beforeend', '<div data-slot="agility-surface-bar"><ui-segmented-control '
    + 'data-slot="segmented-control"></ui-segmented-control><p data-slot="agility-surface-parity">Not checked yet</p>'
    + '<p data-slot="agility-surface-status">Showing the email.'
    + '</p></div><ui-popover data-slot="agility-block-popover"><button>+ Block</button></ui-popover>');
  mountHeader({ doc, editor, nav });
  return { doc, editor, window, nav, resize, header: /** @type {HTMLElement} */ (doc.querySelector('.top')) };
}

const ORDER = 'h1, #check, #more, a[href="/live"], [data-slot=segmented-control], [data-slot=agility-block-popover], '
  + '[data-slot=agility-publish], [data-slot=agility-surface-parity]';
const order = (/** @type {ReturnType<typeof open>} */ { header }) => [...header.querySelectorAll(ORDER)]
  .map((node) => node.id || node.getAttribute('data-slot')?.replace('agility-', '') || node.localName);
const unseen = (/** @type {ReturnType<typeof open>} */ { doc }, /** @type {string} */ part) => {
  const { style, textContent } = /** @type {HTMLElement} */ (doc.querySelector(part));
  return [style.position === 'absolute' && style.inlineSize === '1px', textContent];
};

test('what you make stands first and what you end with last, and Tab goes the same way', () => {
  const make = ['h1', 'block-popover', 'segmented-control'], end = ['surface-parity', 'check', 'publish'];
  assert.deepEqual(order(open({ width: 1440, height: 900, em: 16 })), [...make, 'a', 'more', ...end]);
  for (const width of [390, 900]) {
    const page = open({ width, height: 844, em: 16 });
    assert.deepEqual(order(page), [...make, 'more', 'a', ...end], `${width}: Live page is in More`);
    assert.ok(page.doc.querySelector('#more ui-popover-content a[href="/live"]'));
    // A wider window takes it out again, before More.
    page.resize({ width: 1440, height: 900, em: 16 });
    assert.deepEqual(order(page), [...make, 'a', 'more', ...end]);
  }
});

test('what the switches and buttons show is read out and not drawn', () => {
  for (const [width, em] of [[1440, 16], [1440, 32], [390, 16]]) {
    const page = open({ width, height: 900, em });
    assert.deepEqual(unseen(page, '[data-slot=agility-surface-status]'), [true, 'Showing the email.']);
    assert.deepEqual(unseen(page, '[data-slot=agility-publish] small'), [true, 'Run Check page first']);
  }
});

test('what the check found stands beside Check page, and where the header is full, in the bar\'s line', async () => {
  const found = '[data-slot=agility-surface-parity]', page = open({ width: 1440, height: 900, em: 16 });
  const drawn = (/** @type {ParentNode} */ where) => {
    const node = /** @type {HTMLElement} */ (where.querySelector('[data-slot=agility-found]'));
    return node.style.display === 'none' ? '' : node.textContent;
  };
  const shown = () => [drawn(page.header), drawn(page.editor)];
  const settled = () => new Promise((done) => { setTimeout(done); });
  await settled();
  assert.deepEqual([unseen(page, found), shown()], [[true, 'Not checked yet'], ['Not checked yet', '']]);
  assert.equal(page.doc.getElementById('check')?.previousElementSibling?.getAttribute('data-slot'), 'agility-found');
  page.resize({ width: 900, height: 900, em: 16 });
  assert.deepEqual(shown(), ['', 'Page not checked yet']);
  const summary = /** @type {Element} */ (page.doc.querySelector(found));
  summary.textContent = '1 problem on Web · Email: 3 differences';
  await settled();
  assert.deepEqual(shown(), ['', '1 problem on Web · Email: 3 differences']);

  // Too long for one line beside Check page, it breaks between two parts, and leaves no dot behind.
  const beside = page.header.querySelector('[data-slot=agility-found]');
  Object.defineProperties(beside, { scrollWidth: { value: 400 }, clientWidth: { value: 300, configurable: true } });
  page.resize({ width: 1440, height: 900, em: 16 });
  assert.deepEqual(shown(), ['1 problem on Web\nEmail: 3 differences', '']);

  // A window that gets wider or narrower breaks it anew.
  Object.defineProperties(beside, { clientWidth: { value: 500, configurable: true } });
  page.window.dispatchEvent(new page.window.Event('resize'));
  assert.deepEqual(shown(), ['1 problem on Web · Email: 3 differences', '']);
  Object.defineProperties(beside, { clientWidth: { value: 200, configurable: true } });
  page.window.dispatchEvent(new page.window.Event('resize'));
  assert.deepEqual(shown(), ['1 problem on Web\nEmail: 3 differences', '']);
});

test('in a narrow bar the result shows whole parts only, and says there is more', async () => {
  const page = open({ width: 390, height: 844, em: 16 });
  const line = /** @type {HTMLElement} */ (page.editor.querySelector('[data-slot=agility-found]'));
  // Ten px a letter, in 340 px.
  Object.defineProperties(line, { scrollWidth: { get: () => (line.textContent ?? '').length * 10 },
    clientWidth: { value: 340 } });
  const says = async (/** @type {string} */ words) => {
    /** @type {Element} */ (page.doc.querySelector('[data-slot=agility-surface-parity]')).textContent = words;
    await new Promise((done) => { setTimeout(done); });
    return line.textContent;
  };
  assert.equal(await says('7 problems on Web · Email: 7 differences from Web · Terminal: 8'),
    '7 problems on Web · more in Proof');
  assert.equal(await says('Clean on Web · Email: 7 differences · Terminal: 8'), 'Email: 7 differences · more in Proof');
  assert.equal(await says('Clean on Web · Terminal: 2'), 'Clean on Web · Terminal: 2', 'what fits stays whole');
  // More is said to be there only when it found something, or was not checked.
  assert.equal(await says('Clean on Web · Clean on Email · Clean on Terminal'), 'Clean on Web, Email and Terminal');
  assert.equal(await says('Email: 7 differences from Web · Clean on Terminal'), 'Email: 7 differences from Web');
  assert.equal(await says('Clean on Web and Email · Terminal not checked'), 'Clean on Web and Email · more in Proof');
});

test('Publish request stands right after Check page', () => {
  const { doc } = open({ width: 1280, height: 800, em: 16 });
  assert.equal(doc.getElementById('check')?.nextElementSibling, doc.querySelector('[data-slot=agility-publish]'),
    'still right after Check page (#494)');
});

test('the surface switch wraps rather than run past a narrow window', () => {
  const { doc } = open({ width: 390, height: 844, em: 32 });
  const surfaces = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=segmented-control]'));
  assert.equal(surfaces.style.flexWrap, 'wrap');
});
