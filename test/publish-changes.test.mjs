// The list of what a publish changes. The author decides from it, so it must never leave anything out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { publishChanges, wordsIn } from '../src/core/publish-changes.js';
import { fullPage } from '../test-support/barkpark-rows.mjs';
import { stored } from '../test-support/barkpark-publish.mjs';

const page = () => {
  const doc = /** @type {any} */ (fullPage());
  doc.fields = [{ name: 'ingress', title: 'Ingress', type: 'portableDoc' }, { name: 'author.name', type: 'string' }];
  doc.values = { ingress: { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello ', marks: [] },
    { type: 'text', text: 'there', marks: [{ type: 'link', href: 'https://example.org/a' }] }] }] },
  author: { name: 'Nobody' } };
  return /** @type {any} */ (stored(doc));
};
/** @param {(content: any, version: any) => void} change */
function changes(change) {
  const after = page();
  change(after.content, after);
  return publishChanges(page(), after);
}
const lines = (/** @type {any[]} */ list) => list.map(({ kind, what, from, to }) => [kind, what, from, to]);

test('the same page has no changes, whatever the order of its keys', () => {
  const turned = (/** @type {any} */ value) => Array.isArray(value) ? value.map(turned)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse()
      .map(([key, item]) => [key, turned(item)])) : value;
  assert.deepEqual(publishChanges(page(), page()), []);
  assert.deepEqual(publishChanges(page(), turned(page())), []);
});

test('each change is one line, with its words before and after', () => {
  assert.deepEqual(lines(changes((content, version) => {
    version.title = 'Another title';
    content.sections[0].blocks[1].text = 'New words';
    content.values.author.name = 'Somebody';
    content.seo.metaTitle = 'For search';
    delete content.hidden;
    content.slug = 'made-up';
  })), [
    ['changed', 'The page’s title', 'A made-up page', 'Another title'],
    ['changed', 'Paragraph “New words”: the text', page().content.sections[0].blocks[1].text, 'New words'],
    ['changed', 'The field “Author”, name', 'Nobody', 'Somebody'],
    ['changed', 'Search settings, meta title', 'Made up', 'For search'],
    ['removed', 'Hidden', 'no', ''], ['added', 'The page’s web address', '', 'made-up'],
  ]);
});

test('blocks and sections that came, went or moved are named by their words', () => {
  const first = page().content.sections[0].blocks[0];
  const list = changes((content) => {
    const [, two, ...rest] = content.sections[0].blocks;
    content.sections[0].blocks = [two, { id: 'new', type: 'paragraph', text: 'A new one' }, ...rest];
    content.sections.reverse();
  });
  assert.ok(lines(list).some(([kind, what, , to]) => kind === 'added' && what.startsWith('Paragraph “A new one”')
    && to === 'A new one'));
  assert.ok(lines(list).some(([kind, , from]) => kind === 'removed' && from === wordsIn(first)));
  assert.ok(list.some(({ kind, what }) => kind === 'moved' && what === 'The order of the sections'));
  const moved = changes((content) => { content.sections[0].blocks.reverse(); });
  assert.deepEqual(lines(moved), [['moved', 'The order of the blocks in section 1', '', '']]);
});

test('only a block on the canvas can be gone to', () => {
  const [here] = changes((content) => { content.sections[0].blocks[1].text = 'x'; });
  const [later] = changes((content) => { content.sections[1].blocks[1].text = 'x'; });
  const [gone] = changes((content) => { content.sections[0].blocks.splice(1, 1); });
  assert.deepEqual([here.block, later.block, gone.block], ['p1', undefined, undefined]);
  assert.match(later.what, / in section 2: the text$/);
});

test('a link shows where it goes, and formatting is a change without other words', () => {
  const link = changes((content) => {
    content.values.ingress.blocks[0].content[1].marks[0].href = 'https://example.org/b';
  });
  assert.deepEqual(lines(link), [['changed', 'The field “Ingress”', 'Hello there (https://example.org/a)',
    'Hello there (https://example.org/b)']]);
  const [bold] = changes((content) => { content.values.ingress.blocks[0].content[0].marks = [{ type: 'italic' }]; });
  assert.deepEqual([bold.kind, bold.from], ['changed', bold.to]);
});

test('another spelling of the same section is no change for readers, and is still in the list', () => {
  const list = changes((content) => { content.sections[1].layout.grid = { row: 'token:row.m', gap: 'token:gap.m' }; });
  assert.deepEqual(lines(list), [['stored', 'Section 2', '', '']]);
  const bare = /** @type {any} */ (stored(fullPage())), full = structuredClone(bare);
  Object.assign(full.content, { fields: [], values: {} });
  assert.deepEqual(publishChanges(bare, full).map(({ kind, path }) => [kind, path]),
    [['stored', '/fields'], ['stored', '/values']]);
  assert.deepEqual(publishChanges(full, bare).map(({ kind }) => kind), ['stored', 'stored']);
});

test('a page that was never published is new in all its parts', () => {
  const list = publishChanges(null, page());
  assert.ok(list.every(({ kind, from }) => kind === 'added' && from === ''));
  const all = list.map(({ to }) => to).join('\n');
  for (const words of ['A made-up page', 'A later section, not shown here.', 'Hello there', 'Made up']) {
    assert.ok(all.includes(words), words);
  }
  assert.deepEqual(publishChanges(null, { title: null, content: {} }), []);
});

test('a picture kept in the page is said, not printed', () => {
  assert.equal(wordsIn({ src: 'data:image/png;base64,AAAA', alt: 'A harbour' }),
    'a file kept in the page · A harbour');
});

/** Every place in a value. @param {any} value @param {string[]} [at] @returns {string[][]} */
const places = (value, at = []) => [at, ...(value && typeof value === 'object'
  ? Object.keys(value).flatMap((key) => places(value[key], [...at, key])) : [])];

test('no change anywhere on a page is left out', () => {
  let tried = 0;
  const base = page();
  for (const at of places(base).filter((path) => path.length && path.join() !== 'content')) {
    const others = [null, '', 'x', 0, 7, false, true, [], {}, ['x'], { x: null }, undefined];
    for (const other of others) {
      for (const swap of [false, true]) {
        const after = page();
        let parent = after;
        for (const key of at.slice(0, -1)) parent = parent[key];
        const key = /** @type {string} */ (at.at(-1));
        if (other === undefined && Array.isArray(parent)) parent.splice(Number(key), 1);
        else if (other === undefined) delete parent[key];
        else parent[key] = other;
        if (after.title === undefined) after.title = null;
        const same = JSON.stringify(after) === JSON.stringify(base);
        const list = swap ? publishChanges(after, base) : publishChanges(base, after);
        assert.equal(list.length === 0, same, `${at.join('/')} → ${JSON.stringify(other)}${swap ? ', back' : ''}`);
        for (const { what, from, to, path } of list) {
          assert.ok(what && typeof from === 'string' && typeof to === 'string' && path.startsWith('/'));
          // The line is about the part that was changed: the same top part of the page.
          assert.equal(path.split('/')[1], at[0] === 'title' ? 'title' : at[1]);
        }
        tried += 1;
      }
    }
  }
  assert.ok(tried > 2000, `${tried}`);
});
