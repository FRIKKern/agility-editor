// The list of what a publish changes, made from what readers get now and after.
import assert from 'node:assert/strict';
import test from 'node:test';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { publishChanges, UNSEEN } from '../src/chrome/publish-changes.js';
import { fullPage } from '../test-support/barkpark-rows.mjs';
import { stored } from '../test-support/barkpark-publish.mjs';

const page = () => /** @type {any} */ (stored(fullPage()));
/** @param {(content: any, version: any) => void} change @param {(content: any) => void} [first] */
function changes(change, first = () => {}) {
  const before = page();
  first(before.content);
  const after = structuredClone(before);
  change(after.content, after);
  return /** @type {any[]} */ (publishChanges(before, after));
}
const lines = (/** @type {any[]} */ list) => list.map(({ kind, what, from, to, note = '' }) =>
  [kind, what, from, to, note]);
/** A page where only this block is in the first section, and then with `next` in its place. */
const block = (/** @type {any} */ was, /** @type {any} */ next) => changes(({ sections }) => {
  sections[0].blocks[1] = { id: 'p1', ...next };
}, ({ sections }) => { sections[0].blocks[1] = { id: 'p1', ...was }; });
const notes = (/** @type {any[]} */ list) => list.map(({ note = '' }) => note);
const OLD = 'Start with a shape. See how it fits on a wide or compact page.';

test('the same page has no changes, whatever the order of its keys', () => {
  const turned = (/** @type {any} */ value) => Array.isArray(value) ? value.map(turned)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse()
      .map(([key, item]) => [key, turned(item)])) : value;
  assert.deepEqual(publishChanges(page(), turned(page())), []);
});

test('each block that readers get differently is one row, and settings have their own', () => {
  assert.deepEqual(lines(changes((content, version) => {
    version.title = 'Another title';
    content.sections[0].blocks[1].text = 'New words';
    content.sections[1].blocks[1].text = 'Further down';
    content.seo.metaTitle = 'For search';
    content.slug = { current: 'made-up' };
  })), [
    ['changed', 'The page’s title', 'A made-up page', 'Another title', ''],
    ['changed', 'Paragraph “New words”', OLD, 'New words', ''],
    ['changed', 'Paragraph “Further down” in section 2', 'A later section, not shown here.', 'Further down', ''],
    ['added', 'The page’s web address', '', 'made-up', ''],
    ['changed', 'The title in search results', 'Made up', 'For search', ''],
  ]);
});

test('blocks and sections that came, went or moved', () => {
  const list = lines(changes((content) => {
    const [, second, ...rest] = content.sections[0].blocks;
    content.sections[0].blocks = [{ id: 'new', type: 'paragraph', text: 'A new one' }, ...rest, second];
    for (const { places } of /** @type {any[]} */ (Object.values(content.sections[0].layout.frames))) {
      if (!places) continue;
      places.new = places.h1;
      delete places.h1;
    }
    content.sections.reverse();
  }));
  assert.deepEqual(list, [
    ['added', 'Paragraph “A new one” in section 2', '', 'A new one', ''],
    ['removed', 'Heading “Welcome” in section 2', 'Welcome', '', ''],
    ['moved', 'The order of the blocks in section 2', '', '', ''],
    ['moved', 'The order of the sections', '', '', ''],
  ]);
  const [here] = changes((content) => { content.sections[0].blocks[1].text = 'x'; });
  const [later] = changes((content) => { content.sections[1].blocks[1].text = 'x'; });
  assert.deepEqual([here.block, later.block], ['p1', undefined], 'only one on the canvas can be gone to');
});

test('a place is one sentence, and the screen is named only when it is one of them', () => {
  const pinned = 'It has a new place or size on wide screens.', both = 'It has a new place or size.';
  const move = (/** @type {string} */ frame, /** @type {number[]} */ area) => (/** @type {any} */ { sections }) => {
    sections[0].layout.frames[frame].places.p1.area = area;
  };
  assert.deepEqual(notes(changes(move('wide', [4, 6, 7, 20]))), [pinned]);
  const pin = (/** @type {any} */ { sections }) => {
    sections[0].layout.frames.compact = { cols: 8, pin: { by: 'owner', reason: 'Mine' }, places: {
      h1: { area: [1, 1, 2, 9] }, p1: { area: [2, 1, 3, 9] }, img: { area: [3, 1, 4, 9] },
      a1: { area: [4, 1, 5, 9] } } };
  };
  assert.deepEqual(notes(changes(move('compact', [2, 1, 3, 5]), pin)),
    ['It has a new place or size on small screens.']);
  assert.deepEqual(notes(changes((content) => {
    move('compact', [2, 1, 3, 5])(content);
    move('wide', [4, 6, 7, 20])(content);
  }, pin)), [both]);
  // A phone stacks the blocks by itself when nobody arranged it, so a wide move sideways is none there.
  const follow = (/** @type {any} */ { sections }) => { sections[0].layout.frames.compact = { cols: 8 }; };
  assert.deepEqual(notes(changes(move('wide', [4, 6, 7, 20]), follow)), [pinned]);
  const last = changes(move('wide', [20, 2, 23, 12]), follow);
  assert.deepEqual(last.find(({ block: id }) => id === 'p1')?.note, both, 'below another block, it is so on both');
});

test('a move into empty rows, or a new block above, says nothing about the others', () => {
  // Empty rows take no room on the live page.
  assert.deepEqual(lines(changes(({ sections }) => {
    for (const place of /** @type {any[]} */ (Object.values(sections[0].layout.frames.wide.places))) {
      place.area[0] += 3;
      place.area[2] += 3;
    }
  })), [['unseen', UNSEEN, '', '', '']]);
  const list = changes(({ sections }) => {
    const [{ blocks, layout }] = sections;
    blocks.unshift({ id: 'new', type: 'paragraph', text: 'On top' });
    for (const place of /** @type {any[]} */ (Object.values(layout.frames.wide.places))) {
      place.area[0] += 3;
      place.area[2] += 3;
    }
    layout.frames.wide.places.new = { area: [1, 2, 4, 12] };
  }, ({ sections }) => { sections[0].layout.frames.compact = { cols: 8 }; });
  assert.deepEqual(lines(list), [['added', 'Paragraph “On top”', '', 'On top', '']]);
});

test('pictures and links are said as new, gone or another, also when the words changed', () => {
  const image = (/** @type {any} */ more) => ({ type: 'image', alt: 'A harbour', ...more });
  const one = { src: 'https://example.org/a.png?token=SECRET' }, two = { src: 'https://example.org/b.png' };
  assert.deepEqual(notes(block(image(one), image(two))), ['It has another picture.']);
  const gone = block(image(one), image({ src: '' }));
  assert.deepEqual([gone[0].kind, gone[0].from], ['removed', 'A harbour'], 'readers don’t get one without a picture');
  const [both] = block(image(one), image({ ...two, alt: 'A boat' }));
  assert.deepEqual([both.from, both.to, both.note], ['A harbour', 'A boat', 'It has another picture.']);
  const link = (/** @type {string} */ href, label = 'Tickets') => ({ type: 'action', label, href });
  assert.deepEqual(notes(block(link('https://example.org/a'), link('https://example.org/b'))),
    ['It has another link.']);
  const [words] = block(link('https://example.org/a'), link('https://example.org/b', 'Buy tickets'));
  assert.deepEqual([words.what, words.from, words.to, words.note],
    ['Action “Buy tickets”', 'Tickets', 'Buy tickets', 'It has another link.']);
  assert.doesNotMatch(JSON.stringify([gone, both]), /SECRET|https/);
});

test('a picture or a link that came or went inside a block is said, and a block of no known kind has no name', () => {
  const gallery = (/** @type {string[]} */ names) => ({ type: 'gallery', items: names.map((name) => ({ type: 'image',
    id: name, src: `https://example.org/${name}.png` })) });
  assert.match(notes(block(gallery(['a']), gallery(['a', 'b'])))[0], /^It has a new picture\./);
  assert.match(notes(block(gallery(['a', 'b']), gallery(['a'])))[0], /^A picture in it is gone\./);
  const [gone] = changes(({ sections }) => {
    sections[0].blocks.splice(2, 1);
    for (const { places } of /** @type {any[]} */ (Object.values(sections[0].layout.frames))) delete places?.img;
  });
  assert.deepEqual([gone.kind, gone.what, gone.note], ['removed', 'Block', 'It has no words.']);
});

test('a setting that isn’t plain words has no row, and is in the last line', () => {
  const list = changes((content, version) => {
    version.title = 'Another title';
    content.seo.metaTitle = { note: 'SECRET' };
  });
  assert.deepEqual(list.map(({ kind, to }) => [kind, to]),
    [['changed', 'Another title'], ['removed', ''], ['unseen', '']]);
  assert.doesNotMatch(JSON.stringify(list), /SECRET|object/);
  const back = changes((content) => { content.seo.metaTitle = 'Words'; }, (content) => {
    content.seo.metaTitle = { note: 'SECRET' };
  });
  assert.deepEqual(back.map(({ kind, to }) => [kind, to]), [['added', 'Words'], ['unseen', '']]);
});

test('the same words drawn in another way look different', () => {
  const heading = { type: 'heading', heading: 'Hello', level: 2 };
  assert.deepEqual(notes(block(heading, { ...heading, level: 3 })), ['It looks different.']);
  const text = (/** @type {boolean} */ italic) => ({ type: 'paragraph',
    content: portableParagraph([{ text: 'Hello ' }, { text: 'there', italic }]) });
  assert.deepEqual(notes(block(text(false), text(true))), ['It looks different.']);
});

test('a page readers can’t see now, and one that can’t be drawn', () => {
  const list = /** @type {any[]} */ (publishChanges(null, page()));
  assert.ok(list.every(({ kind, from }) => (kind === 'added' || kind === 'unseen') && from === ''));
  assert.match(list.map(({ to }) => to).join('\n'), /A made-up page[^]*Welcome[^]*A later section, not shown here/);
  const broken = page();
  broken.content.sections[0].layout = 'x';
  assert.equal(publishChanges(page(), broken), null, 'nobody can say what readers would get');
  const [first, ...rest] = /** @type {any[]} */ (publishChanges(broken, page()));
  assert.match(first.note, /Agility can’t draw it/);
  assert.ok(rest.some(({ kind, what }) => kind === 'added' && what === 'Section 1'));
});
