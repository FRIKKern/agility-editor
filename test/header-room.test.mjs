// The standalone header is one row of controls: what the hand uses to the left, what you end with to the right, and
// between them what the page says. On a phone it is two rows. The surfaces are in More where there is little room, but
// for a page that shows Email or Terminal. What the switches already show is read out and not drawn. The surface switch
// wraps in a narrow window.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { mountHeader, mountMore } from '../src/chrome/standalone-header.js';
import { createNewPage } from '../src/model/new-page.js';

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
  editor.innerHTML = '<div data-slot="agility-bar"><div data-slot="toolbar"><button>Undo</button></div></div>'
    + '<div data-slot="agility-publish">'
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
  + '[data-slot=agility-publish], [data-slot=toolbar], [data-slot=agility-said], #reset';
const order = (/** @type {ReturnType<typeof open>} */ { header }) => [...header.querySelectorAll(ORDER)]
  .map((node) => node.id || node.getAttribute('data-slot')?.replace('agility-', '') || node.localName);
const unseen = (/** @type {ReturnType<typeof open>} */ { doc }, /** @type {string} */ part) => {
  const { style, textContent } = /** @type {HTMLElement} */ (doc.querySelector(part));
  return [style.position === 'absolute' && style.inlineSize === '1px', textContent];
};

const WIDE = ['h1', 'block-popover', 'toolbar', 'said', 'segmented-control', 'more', 'a', 'reset', 'check', 'publish'];
const NARROW = [...WIDE.slice(0, 4), 'more', 'segmented-control', ...WIDE.slice(6)];
// More ends the first row, and what the page says has a line of its own under both.
const PHONE = ['h1', 'block-popover', 'more', 'segmented-control', 'a', 'reset', 'toolbar', 'check', 'publish', 'said'];

test('what the hand uses stands first and what you end with last, and Tab goes the same way', () => {
  const looks = /** @type {[number, number, string[]][]} */ ([[1440, 16, WIDE], [1440, 32, NARROW], [900, 16, NARROW],
    [390, 16, PHONE], [390, 32, PHONE]]);
  for (const [width, em, row] of looks) {
    const page = open({ width, height: 844, em });
    assert.deepEqual(order(page), row, `${width} px, ${em} px text`);
    assert.ok(page.doc.querySelector('#more ui-popover-content a[href="/live"]'), 'Live page is in More');
    // A window that gets wider or narrower has the row of its new width.
    for (const [next, size, then] of looks) {
      page.resize({ width: next, height: 844, em: size });
      assert.deepEqual(order(page), then, `${width} to ${next} px, ${size} px text`);
    }
  }
});

test('a page that shows Email has the whole switch in the row, and focus stays on what was pressed', async () => {
  const page = open({ width: 390, height: 844, em: 16 }), { doc } = page;
  const settled = () => new Promise((done) => { setTimeout(done); });
  const surfaces = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=segmented-control]'));
  const email = surfaces.appendChild(doc.createElement('button'));
  const more = /** @type {any} */ (doc.getElementById('more'));
  more.open = true;
  email.focus();
  surfaces.setAttribute('value', 'email');
  await settled();
  assert.deepEqual([order(page).indexOf('segmented-control'), more.open], [PHONE.length - 2, false]);
  assert.ok(!surfaces.closest('#more') && doc.activeElement === email, 'and More is shut');
  surfaces.setAttribute('value', 'web');
  await settled();
  assert.ok(surfaces.closest('#more') && doc.activeElement === more.querySelector('button'), 'back on Web: in More');
});

test('what the switches and buttons show is read out and not drawn', () => {
  for (const [width, em] of [[1440, 16], [1440, 32], [390, 16]]) {
    const page = open({ width, height: 900, em });
    assert.deepEqual(unseen(page, '[data-slot=agility-surface-status]'), [true, 'Showing the email.']);
    assert.deepEqual(unseen(page, '[data-slot=agility-publish] small'), [true, 'Run Check page first']);
  }
});

test('what the check found stands in the one place for words, and describes Check page', async () => {
  const found = '[data-slot=agility-surface-parity]', page = open({ width: 1440, height: 900, em: 16 });
  const line = () => page.doc.querySelector('[data-slot=agility-said-line] [data-slot=agility-found]')?.textContent;
  const settled = () => new Promise((done) => { setTimeout(done); });
  await settled();
  assert.deepEqual([unseen(page, found), line()], [[true, 'Not checked yet'], 'Page not checked yet']);
  const by = page.doc.querySelector('#check button')?.getAttribute('aria-describedby') ?? '';
  assert.equal(page.doc.getElementById(by)?.textContent, 'Not checked yet');
  const summary = /** @type {Element} */ (page.doc.querySelector(found));
  summary.textContent = '1 problem on Web · Email: 3 differences';
  await settled();
  assert.equal(line(), '1 problem on Web · Email: 3 differences');
});

test('a page with nothing written on it says nothing of a check', async () => {
  const page = open({ width: 1440, height: 900, em: 16 }), editor = /** @type {any} */ (page.editor);
  const says = async (/** @type {any} */ section) => {
    editor.section = section;
    page.doc.querySelector('[data-slot=agility-surface-parity]')?.setAttribute('data-again', String(Math.random()));
    await new Promise((done) => { setTimeout(done); });
    return page.doc.querySelector('[data-slot=agility-found]')?.textContent;
  };
  const written = createNewPage();
  written.blocks[0].heading = 'A quiet day';
  assert.deepEqual([await says(createNewPage()), await says(written), await says({ ...written, blocks: [] })],
    ['', 'Page not checked yet', '']);
});

test('in little room the result shows whole parts only, and says there is more', async () => {
  const page = open({ width: 390, height: 844, em: 16 });
  const line = /** @type {HTMLElement} */ (page.doc.querySelector('[data-slot=agility-found]'));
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

test('in the row the result takes two lines with little room, and then its first part stands alone', async () => {
  const page = open({ width: 1024, height: 768, em: 16 });
  const line = /** @type {HTMLElement} */ (page.doc.querySelector('[data-slot=agility-found]'));
  let room = 0;
  // Ten px a letter, and 16 px a line.
  const lines = () => (line.textContent ?? '').split(line.style.whiteSpace === 'pre-line' ? '\n' : '\0')
    .flatMap((part) => part.split(line.style.whiteSpace === 'pre-line' ? ' ' : '\0').reduce(
      (/** @type {string[]} */ all, word) => all.length && `${all.at(-1)} ${word}`.length * 10 <= room
        ? [...all.slice(0, -1), `${all.at(-1)} ${word}`] : [...all, word], []));
  Object.defineProperties(line, { clientWidth: { get: () => room }, offsetHeight: { get: () => lines().length * 16 },
    scrollWidth: { get: () => Math.max(...lines().map((each) => each.length)) * 10 } });
  const says = async (/** @type {number} */ px, /** @type {string} */ words) => {
    room = px;
    /** @type {Element} */ (page.doc.querySelector('[data-slot=agility-surface-parity]')).textContent = '';
    await new Promise((done) => { setTimeout(done); });
    /** @type {Element} */ (page.doc.querySelector('[data-slot=agility-surface-parity]')).textContent = words;
    await new Promise((done) => { setTimeout(done); });
    return [line.textContent, lines().length];
  };
  const found = '1 problem on Web · Email: 1 difference from Web · Terminal: 2';
  assert.deepEqual([await says(700, found), await says(330, found), await says(170, found), await says(110, found),
    await says(120, 'Clean on Web · Email: 3 differences from Web · Clean on Terminal')],
  [[found, 1], ['1 problem on Web · more in Proof', 1], ['1 problem on Web\nmore in Proof', 2],
    ['1 problem on Web', 2], ['Email: 3 differences', 2]]);
  assert.equal(line.style.overflowWrap, 'normal', 'never half a word');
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
