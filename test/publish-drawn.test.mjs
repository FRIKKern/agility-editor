// The list of changes against the live page itself, for a change of anything anywhere. The drawn page is read in
// another way here than the list does it: cut at its blocks, and its tags taken out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { renderPageShape } from '../src/canvas/page-render.js';
import { pageOf } from '../src/chrome/barkpark-published.js';
import { drawnPage } from '../src/chrome/drawn-page.js';
import { publishChanges, SETTINGS } from '../src/chrome/publish-changes.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { everyBlock, pageWith } from '../test-support/every-block.mjs';

const LABELS = new Set(['The page’s title', ...SETTINGS.map(([, label]) => label)]);
const NOTE = new RegExp(`^(?:${['It has (?:another|a new) (?:picture|link)', 'A (?:picture|link) in it is gone',
  'It looks different', 'Another part of its picture is shown(?: on (?:wide|small) screens)?',
  'It has a new place or size(?: on (?:wide|small) screens)?', 'It has no words'].join('|')})\\.$`);
const split = (/** @type {string} */ text) => text.split(/[\s…“”]+/).filter(Boolean);

const CELL = '<div data-slot="agility-block">';
const TIES = / (?:data-block|data-agility-child|data-print|id|for|name|aria-(?:labelled|described)by)="[^"]*"/g;
const plain = (/** @type {string} */ html) => html.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** What the live page shows of each block: its words, and its markup without the names that tie it together.
 * @param {any} version */
function live(version) {
  const drawn = /** @type {any} */ (renderPageShape(pageOf(version), { frame: 'wide' }));
  if (drawn.status !== 200) return null;
  /** @type {Map<string, string>} */ const blocks = new Map();
  drawn.html.split('<section ').slice(1).forEach((/** @type {string} */ section, /** @type {number} */ at) => {
    section.split('</section>')[0].split(CELL).slice(1).forEach((cell, i) => {
      const html = cell.trimEnd().replace(/<\/div>$/, '');
      if (html) blocks.set(`${at}/${version.content.sections[at].blocks[i].id}`, html.replace(TIES, ''));
    });
  });
  const heard = [...drawn.html.matchAll(/ (?:alt|placeholder)="([^"]*)"/g)].map(([, said]) => said).join(' ');
  return { blocks, words: plain(`${drawn.html.replace(/<[^>]*>/g, ' ')} ${heard}`).replace(/\s+/g, ' ') };
}

/** @param {any} before @param {any} after @param {string} name */
function agree(before, after, name) {
  const list = publishChanges(before, after), was = live(before), now = live(after);
  if (!now) return void assert.equal(list, null, `${name}: it can’t be drawn`);
  assert.ok(list && was, name);
  assert.equal(list.length === 0, JSON.stringify(before) === JSON.stringify(after), `${name}: something is said`);
  const rows = list.filter(({ kind, what }) => kind !== 'unseen' && !LABELS.has(what));
  for (const id of new Set([...was.blocks.keys(), ...now.blocks.keys()])) {
    if (was.blocks.get(id) === now.blocks.get(id)) continue;
    const [at, block] = id.split('/');
    const kind = !was.blocks.has(id) ? 'added' : !now.blocks.has(id) ? 'removed' : 'changed';
    assert.ok(rows.some((row) => row.kind === kind && (at === '0' ? kind === 'removed' || row.block === block
      : / in section 2$/.test(row.what)) || /^Section \d$/.test(row.what)), `${name}: ${id} is drawn differently`);
  }
  for (const { what, from, to, note } of rows) {
    for (const word of split(from)) assert.ok(was.words.includes(word), `${name}: “${word}” isn’t there now`);
    for (const word of split(to)) assert.ok(now.words.includes(word), `${name}: “${word}” won’t be there`);
    const quoted = /“(.*)”/s.exec(what)?.[1] ?? '';
    for (const word of split(quoted)) assert.ok((was.words + now.words).includes(word), `${name}: “${word}” in a name`);
    for (const said of note?.split(/(?<=\.) /) ?? []) assert.match(said, NOTE, name);
  }
}
/** Every place in a value. @param {any} value @param {string[]} [at] @returns {string[][]} */
const places = (value, at = []) => [at, ...(value && typeof value === 'object'
  ? Object.keys(value).flatMap((key) => places(value[key], [...at, key])) : [])];
const NOTE_BLOCK = { id: 'secret', type: 'internal-note', text: 'SECRET text', title: 'SECRET title' };

test('every type is in the pages these tests change, and is read as a browser reads it', () => {
  assert.deepEqual(everyBlock().map(({ type }) => type).sort(), Object.keys(TYPE_CONTRACTS).sort());
  const page = pageWith(), { html } = /** @type {any} */ (renderPageShape(pageOf(page), { frame: 'wide' }));
  const { document } = new JSDOM(html).window;
  const letters = (/** @type {string} */ words) => words.replace(/\s+/g, '');
  for (const [id, { words }] of drawnPage(page)?.get('all')?.blocks ?? []) {
    const cell = document.querySelector(`[data-block="${id}"]`)?.closest('[data-slot=agility-block]');
    for (const node of cell?.querySelectorAll('[alt], [placeholder]') ?? []) {
      node.prepend(node.getAttribute('alt') ?? node.getAttribute('placeholder') ?? '');
    }
    assert.equal(letters(words), letters(cell?.textContent ?? ''), id);
  }
});

for (const [name, values] of /** @type {[string, any[]][]} */ ([
  ['other words', ['SECRET words']], ['nothing', [undefined, '']], ['a number or a switch', [0, true]],
  ['a note nobody meant to show', [NOTE_BLOCK, [NOTE_BLOCK]]],
])) {
  test(`a change of anything anywhere to ${name}: rows for what is drawn differently, no word that isn’t`, () => {
    let tried = 0;
    // A page for each block, and one for the rest of a page.
    for (const block of everyBlock()) for (const at of places(pageWith([block])).filter((path) => path.length > 1
      && (block.id === 'b0' || (path[2] === '0' && path[3] === 'blocks')))) {
      const before = pageWith([block]);
      for (const value of values) {
        const after = structuredClone(before);
        const parent = at.slice(0, -1).reduce((/** @type {any} */ one, key) => one[key], after);
        const key = /** @type {string} */ (at.at(-1));
        if (value !== undefined) parent[key] = structuredClone(value);
        else if (Array.isArray(parent)) parent.splice(Number(key), 1); else delete parent[key];
        agree(before, after, `${at.join('/')} → ${JSON.stringify(value)}`);
        tried += 1;
      }
    }
    assert.ok(tried > 300, `${tried}`);
  });
}

test('a key nobody knows, in every object on the page, is the last line and nothing else', () => {
  let tried = 0;
  for (const block of everyBlock()) for (const at of places(pageWith([block]).content)) {
    const before = pageWith([block]), after = structuredClone(before);
    const holder = at.reduce((/** @type {any} */ one, key) => one[key], after.content);
    if (!holder || typeof holder !== 'object' || Array.isArray(holder)) continue;
    holder.internalKey = 'SECRET';
    agree(before, after, at.join('/'));
    const list = publishChanges(before, after);
    assert.doesNotMatch(JSON.stringify(list), /SECRET|internalKey/, at.join('/'));
    if (list) assert.deepEqual(list.map(({ kind }) => kind), ['unseen'], at.join('/'));
    tried += 1;
  }
  assert.ok(tried > 100, `${tried}`);
});

test('two changes in one block: neither hides the other', () => {
  for (const block of everyBlock()) {
    const before = pageWith([block]);
    const spots = places(block).filter((at) => at.length && typeof at.reduce((/** @type {any} */ one, key) => one[key],
      block) === 'string' && !['id', 'type'].includes(/** @type {string} */ (at.at(-1))));
    const change = (/** @type {any} */ page, /** @type {string[]} */ at) => {
      const parent = at.slice(0, -1).reduce((/** @type {any} */ one, key) => one[key],
        page.content.sections[0].blocks[0]);
      const key = /** @type {string} */ (at.at(-1));
      parent[key] = /href|src|target|poster/.test(key) ? 'https://example.org/other' : `${parent[key]} changed`;
    };
    for (const one of spots) for (const two of spots) {
      const after = structuredClone(before);
      change(after, one);
      if (one !== two) change(after, two);
      agree(before, after, `${block.type}: ${one.join('/')} and ${two.join('/')}`);
      const row = publishChanges(before, after)?.find(({ block: id }) => id === block.id);
      const was = live(before)?.blocks.get(`0/${block.id}`) ?? '', now = live(after)?.blocks.get(`0/${block.id}`) ?? '';
      const list = (/** @type {string} */ html, /** @type {RegExp} */ of) =>
        [...html.matchAll(of)].map(([all]) => all).join();
      if (list(was, /src="[^"]*"/g) !== list(now, /src="[^"]*"/g)) assert.match(row?.note ?? '', /picture/);
      if (list(was, /href="[^"]*"/g) !== list(now, /href="[^"]*"/g)) assert.match(row?.note ?? '', /link/);
    }
  }
});
