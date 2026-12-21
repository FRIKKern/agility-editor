// The seven PortableDoc catalog blocks drawn by the site page's one block renderer (page-render.js): each in its own
// semantic markup, nested blocks marked as children and drawn by the same renderer, nothing a page stores escaping
// into markup or an address, and a block with nothing to show leaving its cell empty. Pure Node: markup is read with
// jsdom, no browser runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { PAGE_QUERY } from '../src/core/page-shape.js';
import { createM1Page } from '../src/model/m1-page.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';
import { blockHtml, renderPageShape } from '../src/canvas/page-render.js';
import { CATALOG_TYPES } from '../src/canvas/page-render-catalog.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';

const draw = (block) => blockHtml(block, [], new Set(), undefined);
/** The drawn markup as a fragment, so assertions read elements, not strings. */
const parse = (html) => JSDOM.fragment(`<div>${html}</div>`).firstElementChild;
const one = (block) => {
  const root = parse(draw(block));
  assert.equal(root.children.length, 1, `${block.type} draws one element`);
  return root.firstElementChild;
};
const runs = (value) => [{ type: 'text', value }];
const HOSTILE = '<script>alert(1)</script><img src=x onerror=alert(1)>';

/** One full block of each catalog type, every contract field filled. */
const FULL = {
  eyebrow: { id: 'eb', type: 'eyebrow', text: 'New this week' },
  pullquote: { id: 'pq', type: 'pullquote', content: runs('Small stones, long shore.') },
  toc: { id: 'tc', type: 'toc', depth: 3, numbered: true, sticky: true, items: [
    { text: 'Start', level: 1, anchor: 'start' }, { text: 'Detail', level: 2, anchor: 'detail' },
    { text: 'Deep', level: 3, anchor: 'deep' }, { text: 'End', level: 1, anchor: 'end' }] },
  steps: { id: 'st', type: 'steps', steps: [
    { title: 'Open the box', blocks: [{ id: 'st-1', type: 'paragraph', text: 'Lift the lid.' }] },
    { title: 'Plug it in', children: [{ id: 'st-2', type: 'paragraph', text: 'Any socket.' }] }] },
  expandable: { id: 'ex', type: 'expandable', summary: 'Shipping', open: true,
    blocks: [{ id: 'ex-1', type: 'paragraph', text: 'Two days.' }] },
  tabs: { id: 'tb', type: 'tabs', tabs: [
    { label: 'Mac', blocks: [{ id: 'tb-1', type: 'heading', heading: 'Install', level: 3 }] },
    { label: 'Linux', blocks: [{ id: 'tb-2', type: 'paragraph', text: 'Use the package.' }] }] },
  gallery: { id: 'ga', type: 'gallery', caption: 'The shore', layout: 'masonry', items: [
    { src: 'https://img.example/a.png', alt: 'Stones', caption: 'Low tide' },
    { src: 'https://img.example/b.png', alt: 'Waves' }] },
};

test('the catalog is the seven PortableDoc types, each with a contract', () => {
  assert.deepEqual([...CATALOG_TYPES].sort(), Object.keys(FULL).sort());
  for (const type of CATALOG_TYPES) assert.ok(TYPE_CONTRACTS[type], `${type} has a contract`);
});

test('each catalog type draws its own semantic element, marked as its block', () => {
  const tags = { eyebrow: 'P', pullquote: 'BLOCKQUOTE', toc: 'NAV', steps: 'OL', expandable: 'DETAILS', tabs: 'DIV',
    gallery: 'FIGURE' };
  for (const [type, block] of Object.entries(FULL)) {
    const el = one(block);
    assert.equal(el.tagName, tags[type], type);
    assert.equal(el.getAttribute('data-block'), block.id, `${type} is marked`);
    assert.equal(el.getAttribute('data-slot'), `agility-${type}`, `${type} names its slot`);
  }
  assert.equal(one(FULL.eyebrow).textContent, 'New this week');
  assert.equal(one(FULL.pullquote).querySelector('p').textContent, 'Small stones, long shore.');
  assert.equal(one({ id: 'e2', type: 'eyebrow', content: runs('From runs') }).textContent, 'From runs');
});

test('a toc nests its entries by level, links each to its anchor and leaves out entries past its depth', () => {
  const nav = one(FULL.toc);
  assert.equal(nav.getAttribute('aria-label'), 'Contents');
  assert.match(nav.getAttribute('style'), /position: sticky/);
  const top = nav.querySelector(':scope > ol');
  assert.deepEqual([...top.children].map((li) => li.firstElementChild.textContent), ['Start', 'End']);
  assert.equal(top.querySelector(':scope > li > ol > li > a').getAttribute('href'), '#detail');
  assert.equal(top.querySelector(':scope > li > ol > li > ol > li > a').getAttribute('href'), '#deep');
  const shallow = one({ ...FULL.toc, depth: 1, numbered: false, sticky: 'yes' });
  assert.deepEqual([...shallow.querySelectorAll('li')].map((li) => li.textContent), ['Start', 'End']);
  assert.equal(shallow.querySelector('ol'), null, 'unnumbered contents are a ul');
  assert.equal(shallow.hasAttribute('style'), false, 'only `sticky: true` sticks');
  const plain = one({ id: 'tc2', type: 'toc', items: [{ text: 'No anchor' }, { title: 'Titled', anchor: 'a b' }] });
  assert.equal(plain.querySelectorAll('a').length, 1, 'an entry with no anchor is words, not a link');
  assert.equal(plain.querySelector('a').getAttribute('href'), '#a%20b');
});

test('steps number their titled parts and draw nested blocks as children', () => {
  const ol = one(FULL.steps);
  assert.deepEqual([...ol.children].map((li) => li.querySelector('strong').textContent),
    ['Open the box', 'Plug it in']);
  const kids = [...ol.querySelectorAll('[data-agility-child]')];
  assert.deepEqual(kids.map((el) => el.getAttribute('data-agility-child')), ['st-1', 'st-2']);
  assert.deepEqual(kids.map((el) => el.textContent), ['Lift the lid.', 'Any socket.']);
  assert.equal(ol.querySelectorAll('[data-block]').length, 0, 'a nested block is no page block');
});

test('expandable and tabs are details: open as stored, tabs one named group with the first open', () => {
  const ex = one(FULL.expandable);
  assert.equal(ex.open, true);
  assert.equal(ex.querySelector('summary').textContent, 'Shipping');
  assert.equal(ex.querySelector('[data-agility-child="ex-1"]').textContent, 'Two days.');
  assert.equal(one({ ...FULL.expandable, open: 'true' }).open, false, 'only `open: true` opens');
  assert.equal(one({ ...FULL.expandable, summary: '' }).querySelector('summary').textContent, 'More');
  const tabs = one(FULL.tabs);
  const panels = [...tabs.querySelectorAll(':scope > details')];
  assert.deepEqual(panels.map((d) => d.querySelector('summary').textContent), ['Mac', 'Linux']);
  assert.deepEqual(panels.map((d) => d.open), [true, false]);
  assert.deepEqual(new Set(panels.map((d) => d.getAttribute('name'))), new Set(['agility-tabs-/tb']));
  const heading = tabs.querySelector('h3[data-agility-child="tb-1"]');
  assert.equal(heading.textContent, 'Install');
  assert.equal(heading.hasAttribute('id'), false, 'a nested heading takes no page anchor');
  const unnamed = one({ id: 'tb2', type: 'tabs', tabs: [{ blocks: [{ id: 'p', type: 'paragraph', text: 'x' }] }] });
  assert.equal(unnamed.querySelector('summary').textContent, 'Tab 1');
});

/** Each tabs block's group name, in drawing order; a block whose tabs disagree on their name fails. */
const groupNames = (root) => [...root.querySelectorAll('[data-slot="agility-tabs"]')].map((tabs) => {
  const names = new Set([...tabs.querySelectorAll(':scope > details')].map((d) => d.getAttribute('name')));
  assert.equal(names.size, 1, 'one tabs block is one group');
  return [...names][0];
});
const tab = (label, blocks) => ({ label, blocks });
const inner = (id, label) => ({ ...(id === undefined ? {} : { id }), type: 'tabs', tabs: [tab(`${label} one`, [
  { type: 'paragraph', text: `${label} body` }]), tab(`${label} two`, [{ type: 'paragraph', text: 'more' }])] });

test('every tabs block has its own group, nested with no id or a repeated id, or in another section', async () => {
  const outer = { id: 'outer', type: 'tabs', tabs: [
    tab('No ids', [inner(undefined, 'A'), inner(undefined, 'B')]),
    tab('Same ids', [inner('dup', 'C'), { type: 'expandable', summary: 'Inside', blocks: [inner('dup', 'D')] }]),
    tab('Both', [inner('dup', 'E'), inner(undefined, 'F')])] };
  const names = groupNames(parse(draw(outer)));
  assert.equal(names.length, 7, 'the outer tabs and six nested ones');
  assert.equal(new Set(names).size, 7, `no two tabs blocks share a group: ${names.join(', ')}`);
  const at = (block, place) => groupNames(parse(blockHtml(block, [], new Set(), undefined, place)))[0];
  assert.notEqual(at(inner('c', 'G'), 'a/b'), at(inner('b/c', 'H'), 'a'), 'a / inside an id cannot join two places');
  const section = (id) => ({ ...createM1Page(), id, blocks: [inner('tb', id)] });
  const doc = { _id: 'home', _type: 'page', _rev: 'r1', _updatedAt: '2026-12-01T10:00:00.000Z', fields: [],
    sections: [section('s1'), section('s2')] };
  for (const { layout } of doc.sections) for (const frame of Object.values(layout.frames)) frame.places = {};
  const result = renderPageShape(await runQuery([doc], PAGE_QUERY, { id: 'home' }));
  assert.equal(result.status, 200, JSON.stringify(result.findings));
  const pageNames = groupNames(JSDOM.fragment(result.html));
  assert.deepEqual(pageNames, ['agility-tabs-s1/tb', 'agility-tabs-s2/tb'], 'same block id, two sections, two groups');
});

test('ids HTML would read alike (CR and LF, NUL, a lone surrogate and U+FFFD) still name different tabs groups',
  async () => {
    const ids = ['a\rb', 'a\nb', 'a\r\nb', 'a\0b', 'a\ufffdb', 'a\ud800b', 'a/b', 'a\\u{2f}b'];
    const doc = { _id: 'home', _type: 'page', _rev: 'r1', _updatedAt: '2026-12-01T10:00:00.000Z', fields: [],
      sections: [{ ...createM1Page(), blocks: ids.map((id) => inner(id, 'X')) }] };
    for (const frame of Object.values(doc.sections[0].layout.frames)) frame.places = {};
    const result = renderPageShape(await runQuery([doc], PAGE_QUERY, { id: 'home' }));
    assert.equal(result.status, 200, JSON.stringify(result.findings));
    const written = [...result.html.matchAll(/<details name="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(new Set(written).size, ids.length, 'one name per tabs block, as written');
    assert.doesNotMatch(written.join(''), /[\r\n\0\ud800-\udfff]/, 'no character HTML would rewrite');
    // As a browser gets the page: sent as UTF-8, then parsed.
    const sent = new TextDecoder().decode(new TextEncoder().encode(result.html));
    const parsed = groupNames(JSDOM.fragment(sent));
    assert.equal(parsed.length, ids.length);
    assert.equal(new Set(parsed).size, ids.length, `one group per tabs block, as parsed: ${parsed.join(' | ')}`);
  });

test('a toc anchor no address can carry (a lone surrogate) is drawn as words, never thrown', async () => {
  const block = { id: 'tc', type: 'toc', items: [{ text: 'Broken', anchor: '\ud800' },
    { text: 'Fine', anchor: 'fine' }, { text: 'Also broken', anchor: 'x\udfffy' }] };
  let html = '';
  assert.doesNotThrow(() => { html = draw(block); });
  const items = [...parse(html).querySelectorAll('li')];
  assert.deepEqual(items.map((li) => li.textContent), ['Broken', 'Fine', 'Also broken']);
  assert.deepEqual(items.map((li) => li.querySelector('a')?.getAttribute('href') ?? null), [null, '#fine', null]);
  const doc = { _id: 'home', _type: 'page', _rev: 'r1', _updatedAt: '2026-12-01T10:00:00.000Z', fields: [],
    sections: [{ ...createM1Page(), blocks: [block] }] };
  for (const frame of Object.values(doc.sections[0].layout.frames)) frame.places = {};
  const result = renderPageShape(await runQuery([doc], PAGE_QUERY, { id: 'home' }));
  assert.equal(result.status, 200, 'the page is drawn, not a 500');
  assert.match(result.html, /<li dir="auto">Broken<\/li>/);
});

test('a gallery draws each picture as a figure in a list, with its caption and a known layout', () => {
  const fig = one(FULL.gallery);
  assert.equal(fig.getAttribute('data-layout'), 'masonry');
  const imgs = [...fig.querySelectorAll('ul > li > figure img')];
  assert.deepEqual(imgs.map((img) => [img.getAttribute('src'), img.getAttribute('alt')]),
    [['https://img.example/a.png', 'Stones'], ['https://img.example/b.png', 'Waves']]);
  assert.equal(fig.querySelector('li figcaption').textContent, 'Low tide');
  assert.equal(fig.querySelector(':scope > figcaption').textContent, 'The shore');
  const odd = one({ id: 'g2', type: 'gallery', layout: 'x" onload="alert(1)', items: ['https://img.example/c.png'] });
  assert.equal(odd.getAttribute('data-layout'), 'grid', 'a layout that is no plain name falls back to grid');
  assert.equal(odd.hasAttribute('onload'), false);
  assert.equal(odd.querySelector('img').getAttribute('src'), 'https://img.example/c.png', 'a string item is its src');
});

test('stored words never become markup: hostile text in every catalog field is drawn as text', () => {
  const blocks = [
    { id: 'x1', type: 'eyebrow', text: HOSTILE },
    { id: 'x2', type: 'pullquote', text: HOSTILE },
    { id: 'x3', type: 'toc', title: HOSTILE, items: [{ text: HOSTILE, anchor: `"><script>alert(1)</script>` }] },
    { id: 'x4', type: 'steps', steps: [{ title: HOSTILE, text: HOSTILE }] },
    { id: 'x5', type: 'expandable', summary: HOSTILE, blocks: [{ id: 'n', type: 'paragraph', text: HOSTILE }] },
    { id: 'x6', type: 'tabs', tabs: [{ label: HOSTILE, blocks: [{ id: HOSTILE, type: 'paragraph', text: 'ok' }] }] },
    { id: `"><script>alert(1)</script>`, type: 'gallery', caption: HOSTILE,
      items: [{ src: 'https://img.example/a.png', alt: HOSTILE, caption: HOSTILE }] },
  ];
  for (const block of blocks) {
    const html = draw(block);
    assert.ok(html, `${block.type} draws`);
    assert.doesNotMatch(html, /<script|<img src=x/i, `${block.type} escapes its words`);
    const root = parse(html);
    assert.equal(root.querySelectorAll('script, [onerror], [onload]').length, 0, block.type);
    assert.match(root.textContent, /<script>alert\(1\)<\/script>/, `${block.type} shows the words as text`);
  }
});

test('no stored address reaches a link or picture unless it is safe', () => {
  const html = [
    draw({ id: 't', type: 'toc', items: [{ text: 'Go', anchor: 'javascript:alert(1)' }] }),
    draw({ id: 'e', type: 'expandable', summary: 'Links', blocks: [
      { id: 'l1', type: 'link', label: 'Bad', href: 'javascript:alert(1)' },
      { id: 'l2', type: 'action', label: 'Data', href: 'data:text/html,<script>alert(1)</script>' },
      { id: 'l3', type: 'link', label: 'Good', href: 'https://example.com/ok' }] }),
    draw({ id: 'g', type: 'gallery', items: [{ src: 'javascript:alert(1)', alt: 'Bad' },
      { src: 'data:text/html;base64,PHNjcmlwdD4=', alt: 'Worse' }, { src: '//evil.example/x.png', alt: 'Bare' }] }),
  ].join('');
  const root = parse(html);
  const hrefs = [...root.querySelectorAll('[href]')].map((el) => el.getAttribute('href'));
  assert.deepEqual(hrefs, ['#javascript%3Aalert(1)', '#', 'https://example.com/ok'], 'toc stays on the page');
  assert.equal(root.querySelectorAll('[src]').length, 0, 'no refused picture keeps its address');
  assert.equal(root.querySelectorAll('figure [role="img"]').length, 3, 'each refused picture says it is not shown');
  assert.doesNotMatch(html, /(?:href|src)="(?:javascript|data):/i);
});

test('missing, empty and malformed fields leave parts out, and a block with nothing to show draws nothing', () => {
  const empty = [
    { id: 'a', type: 'eyebrow' }, { id: 'b', type: 'eyebrow', text: '   ' }, { id: 'c', type: 'eyebrow', text: 7 },
    { id: 'd', type: 'pullquote', content: [] }, { id: 'e', type: 'pullquote', text: null },
    { id: 'f', type: 'toc' }, { id: 'g', type: 'toc', items: 'start' }, { id: 'h', type: 'toc', items: [null, 3, {}] },
    { id: 'j', type: 'steps' }, { id: 'k', type: 'steps', steps: {} }, { id: 'l', type: 'steps', steps: [{}, null] },
    { id: 'm', type: 'expandable' }, { id: 'n', type: 'expandable', blocks: 'x', children: [null, { id: 'z' }] },
    { id: 'o', type: 'tabs' }, { id: 'p', type: 'tabs', tabs: [null, {}, { label: ' ' }] },
    { id: 'q', type: 'gallery' }, { id: 'r', type: 'gallery', items: [null, 4, {}, { caption: 'no picture' }] },
    { id: 's', type: 'expandable', blocks: [{ id: 'p0', type: 'paragraph', text: '' }] },
  ];
  for (const block of empty) assert.equal(draw(block), '', `${JSON.stringify(block)} draws nothing`);
  // Depth counts from the highest level listed, so a page that starts at level 2 keeps its first level.
  const deep = one({ id: 'i', type: 'toc', depth: 1, items: [{ text: 'Kept', level: 2 }, { text: 'Deep', level: 3 }] });
  assert.equal(deep.textContent, 'Kept');
  const toc = one({ id: 't', type: 'toc', depth: 99,
    items: [{ text: 'Odd level', level: 'x' }, { text: 'Six', level: 9 }] });
  assert.equal(toc.querySelectorAll('li').length, 2, 'an unreadable level is 1 and levels stop at 6');
  const steps = one({ id: 'u', type: 'steps', steps: [{}, { title: 'Only one' }, { blocks: [] }] });
  assert.equal(steps.children.length, 1, 'an empty step leaves no gap in the numbering');
  const gallery = one({ id: 'v', type: 'gallery', caption: 'Soon', items: [] });
  assert.equal(gallery.querySelector('ul'), null);
  assert.equal(gallery.querySelector('figcaption').textContent, 'Soon');
  const nested = one({ id: 'w', type: 'tabs', tabs: [{ label: 'One', blocks: [null, 'x', { type: 'paragraph',
    text: 'kept' }, { id: 'no-type', text: 'left out' }] }] });
  assert.equal(nested.querySelector('details').textContent, 'Onekept');
  assert.equal(nested.querySelector('[data-agility-child=""]').textContent, 'kept', 'a nested block with no id');
});

test('nesting stops at six levels, so a deep or self-repeating tree cannot run off the page', () => {
  let block = { id: 'leaf', type: 'paragraph', text: 'bottom' };
  for (let i = 0; i < 12; i++) block = { id: `ex${i}`, type: 'expandable', summary: `L${i}`, blocks: [block] };
  const root = parse(draw(block));
  assert.equal(root.querySelectorAll('details').length, 6);
  assert.doesNotMatch(root.textContent, /bottom/);
  const loop = { id: 'loop', type: 'expandable', summary: 'Loop' };
  loop.blocks = [loop, loop];
  assert.equal(parse(draw(loop)).querySelectorAll('details').length, 2 ** 6 - 1, 'a cycle is cut at the same depth');
});

test('a page of catalog blocks draws each in its own cell, in reading order, through PAGE_QUERY', async () => {
  const blocks = Object.values(FULL);
  const doc = { _id: 'home', _type: 'page', _rev: 'r1', _updatedAt: '2026-12-01T10:00:00.000Z', fields: [],
    sections: [{ ...createM1Page(), blocks: [...blocks, { id: 'empty', type: 'tabs', tabs: [] }] }] };
  // Unplaced in both frames, so each block stacks in its own row in reading order.
  for (const frame of Object.values(doc.sections[0].layout.frames)) frame.places = {};
  const page = await runQuery([doc], PAGE_QUERY, { id: 'home' });
  const result = renderPageShape(page);
  assert.equal(result.status, 200, JSON.stringify(result.findings));
  const ids = [...result.html.matchAll(/ data-block="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, blocks.map(({ id }) => id), 'nested blocks are children, not page blocks');
  const cells = [...result.html.matchAll(/<div data-slot="agility-block">(.*?)<\/div>$/gm)].map((m) => m[1]);
  assert.equal(cells.length, blocks.length + 1, 'one grid cell per block');
  assert.equal(cells.at(-1), '', 'a tabs block with no tabs leaves its cell empty');
  assert.notEqual(result.title, 'Install', 'a nested heading is not the page title');
  const main = JSDOM.fragment(result.html).querySelector('main');
  for (const type of CATALOG_TYPES) assert.ok(main.querySelector(`[data-slot="agility-${type}"]`), type);
});
