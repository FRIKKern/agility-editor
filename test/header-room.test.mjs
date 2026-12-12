// A window short for its text (1440 × 900 at 200 % text is 28em tall) gives the canvas room: the header draws its
// rows closer, its surface status is unseen, and Width's tools start folded. At 100 % text nothing changes. The surface
// switch wraps in a narrow window. Publish request's
// column is the button's own width, so More follows it with the nav's gap.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { TWO_LINES_NARROW, mountHeader, mountMore } from '../src/chrome/standalone-header.js';
import { createViewportBar } from '../src/chrome/viewport-bar.js';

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
  editor.innerHTML = '<div data-slot="agility-publish" style="display:grid"><ui-button><button data-slot="button">'
    + 'Publish request</button></ui-button><small>Run Check page first</small></div>';
  mountMore(doc);
  const nav = doc.querySelector('.top nav');
  // The surface switch and its status line, as the surface bar puts them in the nav before the header lays it out.
  nav?.insertAdjacentHTML('beforeend', '<div data-slot="agility-surface-bar"><ui-segmented-control '
    + 'data-slot="segmented-control"></ui-segmented-control><p data-slot="agility-surface-status">Showing the email.'
    + '</p></div>');
  mountHeader({ doc, editor, nav });
  return { doc, window, nav, resize, header: /** @type {HTMLElement} */ (doc.querySelector('.top')) };
}

const room = (/** @type {ReturnType<typeof open>} */ { header, nav }) => ({
  padding: header.style.paddingBlock, rowGap: header.style.rowGap, navGap: nav.style.gap,
});

test('at 1440 × 900 with 200 % text the header draws its rows closer', () => {
  const page = open({ width: 1440, height: 900, em: 32 });
  assert.deepEqual(room(page), { padding: '0.75rem', rowGap: '0.5rem', navGap: '0.5rem' });
  const { header } = page;
  assert.ok(header.querySelector('h1') && header.querySelector('a[href="/live"]'), 'the name and Live page stay');
  // Back to 100 % text, the header is laid out as before.
  page.resize({ width: 1440, height: 900, em: 16 });
  assert.deepEqual(room(page), { padding: '', rowGap: '', navGap: '' });
});

test('at 100 % text the header is unchanged, at 1440 × 900, 1280 × 720 and 390 × 844', () => {
  for (const [width, height] of [[1440, 900], [1280, 720], [390, 844]]) {
    assert.deepEqual(room(open({ width, height, em: 16 })), { padding: '', rowGap: '', navGap: '' });
  }
});

// A tagline ("Pages ship with their proof.") meant nothing before a first check. The header names the editor and
// links the live page; Proof says what Check page does.
test('the header holds the name and Live page, with no tagline', () => {
  const { header } = open({ width: 1440, height: 900, em: 16 });
  const top = /** @type {HTMLElement} */ (header.firstElementChild);
  assert.deepEqual([...top.children].map((node) => node.textContent?.trim()), ['Agility', 'Live page']);
});

test('Publish request takes its own width beside Check page, so More follows it with the nav\'s gap', () => {
  const { doc } = open({ width: 1280, height: 800, em: 16 });
  const group = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-publish]'));
  assert.equal(doc.getElementById('check')?.nextElementSibling, group, 'still right after Check page (#494)');
  assert.equal(group.style.gridTemplateColumns, 'max-content');
  // The reason keeps room for two lines and never widens the column.
  const note = /** @type {HTMLElement} */ (group.querySelector('small'));
  assert.equal(note.style.contain, 'inline-size');
  assert.equal(note.style.minBlockSize, '2lh');
});

test('Width\'s tools start folded in a window short for its text, and open in a roomy one', () => {
  const noop = () => {};
  const fold = (/** @type {{ width: number, height: number, em: number }} */ size) => {
    const { doc } = open(size);
    const { bar } = createViewportBar(doc, { onWidthChange: noop, onToggleGuides: noop, onStressChange: noop });
    const tools = /** @type {HTMLElement} */ (bar.querySelector('[data-slot=agility-viewport-tools]'));
    const view = /** @type {HTMLElement} */ (bar.querySelector('[aria-controls]'));
    return [tools.hidden, view.getAttribute('aria-expanded')];
  };
  assert.deepEqual(fold({ width: 1440, height: 900, em: 32 }), [true, 'false'], '1440 × 900, 200 % text');
  assert.deepEqual(fold({ width: 1440, height: 900, em: 16 }), [false, 'true'], '1440 × 900, 100 % text');
  assert.deepEqual(fold({ width: 1280, height: 720, em: 16 }), [false, 'true'], '1280 × 720, 100 % text');
  assert.deepEqual(fold({ width: 390, height: 844, em: 16 }), [true, 'false'], '390 × 844, as before');
});

test('the summary keeps two lines below 1024 px from the layout a new size makes, not a frame later', () => {
  const { window } = new JSDOM(PAGE);
  /** @type {string[]} */ const asked = [];
  Object.assign(window, { matchMedia: (/** @type {string} */ media) => {
    asked.push(media);
    return Object.assign(new window.EventTarget(), { matches: false, media });
  } });
  const doc = window.document;
  const nav = /** @type {Element} */ (doc.querySelector('.top nav'));
  const summary = doc.createElement('p');
  summary.dataset.slot = 'agility-surface-parity';
  nav.append(summary);
  mountHeader({ doc, editor: doc.createElement('div'), nav });
  // One expression: 2lh while 100vw is under 1024 px, 0 from there. A width listener set it a frame late, and the
  // controls under the header moved 24 px after a resize (dev-start-image missed Mobile at 375 px in CI).
  assert.equal(TWO_LINES_NARROW, 'max(0px, min(2lh, (1024px - 100vw) * 1000))');
  assert.equal(summary.style.getPropertyValue('min-block-size') || summary.style.minBlockSize, TWO_LINES_NARROW);
  assert.deepEqual(asked.filter((media) => media.includes('1024')), [], 'no width listener for the summary');
});

// Beside the summary at 768 × 900 and 200 % text the status took two thirds of the row: the counts stood five lines
// tall, and the docked preview under them had no room left above the inspector sheet.
test('in a window short for its text the surface status is unseen but still read, as under 600 px', () => {
  const unseen = (/** @type {ReturnType<typeof open>} */ { doc }) => {
    const { style, textContent } = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-surface-status]'));
    return [style.position, style.inlineSize, style.overflow, style.clipPath, textContent];
  };
  const page = open({ width: 768, height: 900, em: 32 });
  assert.deepEqual(unseen(page), ['absolute', '1px', 'hidden', 'inset(50%)', 'Showing the email.']);
  page.resize({ width: 768, height: 900, em: 16 });
  assert.deepEqual(unseen(page), ['', '', '', '', 'Showing the email.']);
  assert.deepEqual(unseen(open({ width: 1440, height: 900, em: 16 })), ['', '', '', '', 'Showing the email.']);
});

test('the surface switch wraps rather than run past a narrow window', () => {
  const { doc } = open({ width: 390, height: 844, em: 32 });
  const surfaces = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=segmented-control]'));
  assert.equal(surfaces.style.flexWrap, 'wrap');
});
