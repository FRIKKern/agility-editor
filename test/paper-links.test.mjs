// What paper says of a link in a paragraph and a link in a card: its words, then its address, as for a button. Drawn
// by the site renderer and by /live, and read with jsdom: `paper` puts the address where the print rule puts it. No
// browser prints here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LIVE_CSS, renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderCanvas } from '../src/canvas/grid.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createM1Page } from '../src/model/m1-page.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { renderMailArticle, renderMailHtml } from '../src/ops/mail-render.js';

const HREF = 'https://example.org/map', MAP = { label: 'Map', href: HREF };
const RULE = /@media print \{[^@]*a\[data-print\]::after \{ content: ' \(' attr\(data-print\) '\)'; \}/;
const run = (text, href, italic) => ({ text, ...(href && { href }), ...(italic && { italic }) });
const says = (...runs) => ({ type: 'paragraph', content: portableParagraph(runs) });
const card = (action) => ({ type: 'card', slots: { title: 'Way', action } });

function sectionOf(blocks, more) {
  const section = Object.assign(createM1Page(), more);
  section.blocks = blocks.map((block, i) => ({ id: `b${i}`, ...block }));
  section.layout.frames = { wide: { ref: true, cols: 1 } };
  return section;
}

/** The page as readers get it from a site and from /live, each with the print rule that reads the address. */
function pages(t, section) {
  const site = renderPageShape({ id: 'home', draft: false, rev: '1', updatedAt: null, sections: [section],
    readingOrder: section.blocks.map(({ id }) => id), fields: [] });
  assert.equal(site.status, 200, JSON.stringify(site.findings));
  for (const css of [site.css, LIVE_CSS]) assert.match(css, RULE);
  return [site.html, renderLive({ section, fields: [] }, 'wide')].map((html) => {
    const { window } = new JSDOM(html);
    t.after(() => window.close());
    return window.document;
  });
}

const cells = (document) => [...document.querySelectorAll('[data-slot=agility-block]')];
const links = (root) => [...root.querySelectorAll('a')];
const screen = (cell) => cell.textContent;
function paper(cell) {
  const copy = cell.cloneNode(true);
  for (const link of copy.querySelectorAll('a[data-print]')) link.append(` (${link.dataset.print})`);
  return copy.textContent;
}

test('a link in a paragraph and a link in a card print their address, as a button does', (t) => {
  const inside = [{ id: 'c', ...card(MAP) }, { id: 'p', ...says(run('By '), run('map', HREF)) }];
  const section = sectionOf([{ type: 'action', ...MAP }, says(run('See the '), run('map', HREF), run(' first.')),
    card(MAP), { type: 'steps', steps: [{ title: 'Go', blocks: inside }] }]);
  for (const document of pages(t, section)) {
    assert.deepEqual(cells(document).map(screen), ['Map', 'See the map first.', 'WayMap', 'GoWayMapBy map']);
    assert.deepEqual(cells(document).map(paper), [`Map (${HREF})`, `See the map (${HREF}) first.`,
      `WayMap (${HREF})`, `GoWayMap (${HREF})By map (${HREF})`]);
  }
});

test('a link cut into runs prints its address once, after its last run; two links print two', (t) => {
  const section = sectionOf([
    says(run('See '), run('the ', HREF), run('map', HREF, true), run(' now', HREF), run('.')),
    says(run('the ', HREF), run('map', HREF, true)),
    says(run('map', HREF), run(' and '), run('map', HREF)),
    says(run('map', HREF), run('home', 'https://example.org/')),
  ]);
  for (const document of pages(t, section)) {
    assert.deepEqual(cells(document).map((cell) => links(cell).length), [3, 2, 2, 2]);
    assert.deepEqual(cells(document).map(paper), [`See the map now (${HREF}).`, `the map (${HREF})`,
      `map (${HREF}) and map (${HREF})`, `map (${HREF})home (https://example.org/)`]);
  }
});

test('a link can omit a matching full address, a fragment or the address of a blank label', (t) => {
  const section = sectionOf([
    says(run('example.org', HREF), run('/map', HREF, true)), says(run('example.org/MAP', HREF)),
    says(run('Up', '#top')), says(run('Not'), run(' ', HREF), run('seen')),
    says(run('Write', 'mailto:desk@example.org')),
    card({ label: 'example.org/map', href: HREF }), card({ label: 'Up', href: '#top' }),
    card({ label: 'Call', href: 'tel:+4722225555' }),
    { type: 'toc', items: [{ text: 'Start', level: 1, anchor: 'start' }] },
  ]);
  for (const document of pages(t, section)) {
    assert.deepEqual(cells(document).map((cell) => links(cell).length), [2, 1, 1, 1, 1, 1, 1, 1, 1]);
    assert.deepEqual(cells(document).map(paper), ['example.org/map', `example.org/MAP (${HREF})`, 'Up', 'Not seen',
      'Write (desk@example.org)', 'Wayexample.org/map', 'WayUp', 'WayCall (+4722225555)', 'Start']);
  }
});

test('a path with quotes and an ampersand prints from a web address or as written without one', (t) => {
  const href = '/map?a=1&b="2"', blocks = [{ type: 'action', label: 'Map', href }, says(run('map', href)),
    card({ label: 'Map', href })];
  for (const [more, address] of [[{ pageUrl: 'https://example.org/visit' }, 'https://example.org/map?a=1&b=%222%22'],
    [{}, href]]) {
    for (const document of pages(t, sectionOf(blocks, more))) {
      assert.deepEqual(links(document).map((link) => link.getAttribute('href')), [href, href, href]);
      assert.deepEqual(links(document).map((link) => link.dataset.print), [address, address, address]);
    }
  }
});

test('a run with no words parts no link: the address prints once, after the last words; the markup is kept', (t) => {
  const open = `<a href="${HREF}">`, other = 'https://example.org/';
  const cut = [run('Ma', HREF), run(''), run('p', HREF, true)];
  const section = sectionOf([says(...cut, run('s.')), says(run('example.org', HREF), run(''), run('/map', HREF)),
    says(run('Ma', HREF), run('', other), run('p', HREF)), says(run('Map', HREF), run('', HREF, true)),
    says(run('Map', HREF), run(''), run('home', other))]);
  const markup = [`${open}Ma</a>${open}<em>p</em></a>s.`, `${open}example.org</a>${open}/map</a>`,
    `${open}Ma</a><a href="${other}"></a>${open}p</a>`, `${open}Map</a>${open}<em></em></a>`,
    `${open}Map</a><a href="${other}">home</a>`];
  for (const document of pages(t, section)) {
    const drawn = cells(document).map((cell) => cell.firstElementChild.innerHTML);
    assert.deepEqual(drawn.map((html) => html.replace(/ data-print="[^"]*"/g, '')), markup);
    assert.deepEqual(cells(document).map(paper), [`Map (${HREF})s.`, 'example.org/map', `Map (${HREF})`,
      `Map (${HREF})`, `Map (${HREF})home (${other})`]);
  }
  const nodes = [{ id: 'p', type: 'paragraph', content: { content: portableParagraph([...cut, run('s.')]) } }];
  for (const html of [renderMailHtml(nodes), renderMailArticle(nodes).html]) {
    assert.ok(html.includes(`>${markup[0]}</p>`), html);
  }
});

/** What a button, a paragraph's link and a card's link to `/map` print on a page at `pageUrl`. */
const printed = (t, pageUrl, label) => {
  const href = '/map', section = sectionOf([{ type: 'action', label, href }, says(run(label, href)),
    card({ label, href })], { pageUrl });
  return pages(t, section).map((document) => {
    assert.deepEqual(links(document).map((link) => [link.textContent, link.getAttribute('href')]),
      Array(3).fill([label, href]));
    return links(document).map((link) => link.dataset.print);
  });
};
const thrice = (address) => Array(2).fill(Array(3).fill(address));

test('paper compares the words with the saved path before resolving it', (t) => {
  const page = 'https://example.org/visit';
  assert.deepEqual(printed(t, page, 'example.org/MAP'), thrice(HREF), 'control: another path is another address');
  assert.deepEqual(printed(t, page, '/map'), thrice(undefined), 'control: the path as written');
  for (const label of [HREF, 'example.org/map']) assert.deepEqual(printed(t, page, label), thrice(HREF), label);
});

test('a slash in the query prints even when the words give the full address without it', (t) => {
  const href = '/search?q=/', address = 'https://example.org/search?q=/';
  for (const label of ['Search', 'https://example.org/search?q=']) {
    const section = sectionOf([{ type: 'button', text: label, href }, card({ label, href }), says(run(label, href))],
      { pageUrl: 'https://example.org/visit' });
    for (const document of pages(t, section)) {
      assert.deepEqual(links(document).map((link) => [link.textContent, link.getAttribute('href')]),
        Array(3).fill([label, href]));
      const line = `${label} (${address})`;
      assert.deepEqual(cells(document).map(paper), [line, `Way${line}`, line]);
    }
  }
});

test('a path starts from a web page’s address only; from any other it prints as written', (t) => {
  for (const [page, address] of [['http://example.org/visit', 'http://example.org/map'],
    [' HTTPS://example.org/visit', HREF]]) assert.deepEqual(printed(t, page, 'Map'), thrice(address), 'control');
  for (const page of ['file:///visit', 'app://example.org/visit', 'ftp://example.org/visit']) {
    assert.deepEqual(printed(t, page, 'Map'), thrice('/map'), page);
  }
});

test('control: the screen, the canvas, the email and what is stored are the same with and without the address', (t) => {
  const cut = [run('See the '), run('ma', HREF), run('p', HREF, true)];
  const section = sectionOf([says(...cut), card(MAP)]), before = structuredClone(section);
  for (const document of pages(t, section)) {
    assert.deepEqual(cells(document).map(screen), ['See the map', 'WayMap']);
    assert.deepEqual(links(document).map((link) => link.getAttribute('aria-label')), [null, null, null]);
  }
  for (const css of [renderPageShape({ id: 'home', draft: false, rev: '1', updatedAt: null, sections: [section],
    readingOrder: ['b0', 'b1'], fields: [] }).css, LIVE_CSS]) {
    const [screenRules, printRules] = css.split('@media print');
    assert.equal(screenRules.includes('data-print'), false, 'no rule shows the address on the screen');
    assert.equal(printRules.includes('data-print'), true);
  }
  const { window } = new JSDOM('');
  t.after(() => window.close());
  const canvas = window.document.createElement('div');
  renderCanvas(canvas, section, 'wide', { selected: [], lifted: null, showTypeNames: false });
  assert.deepEqual(links(canvas).map((link) => [link.textContent, link.getAttribute('href'), link.dataset.print]),
    [['ma', HREF, undefined], ['p', HREF, undefined], ['Map', HREF, undefined]]);
  const nodes = [{ id: 'p', type: 'paragraph', content: { content: portableParagraph(cut) } }];
  for (const html of [renderMailHtml(nodes), renderMailArticle(nodes).html]) {
    assert.ok(html.includes(`>See the <a href="${HREF}">ma</a><a href="${HREF}"><em>p</em></a></p>`), html);
  }
  assert.deepEqual(section, before);
});
