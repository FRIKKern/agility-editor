// No stored block is ever blank: each of the 46 PortableDoc examples, and a type and a nested type nobody has heard
// of, shows all its words in order on the published page, /live, Email, Terminal and the editor's canvas. The words
// are written by hand in test-support/portable-examples-1.json and -2.json, so a renderer cannot agree with itself.
// Pure Node: no browser runs, so this says nothing about looks. Each test names the block and the surface that failed,
// and one line in the log counts the examples per surface.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderPageShape } from '../src/canvas/page-render.js';
import { emailOf, EXAMPLES, INVENTED, missing, pageOf, SURFACES, WORDLESS } from '../test-support/old-types.mjs';

const ALL = { ...EXAMPLES, ...INVENTED };
const SAYS = /shown as text only\.|can’t be shown here\./i;
/** The types whose words are all there is, so a reader is told nothing. */
const WHOLE = ['action', 'blockquote', 'byline', 'callout', 'card', 'cards', 'code', 'code-tabs', 'columns', 'divider',
  'expandable', 'eyebrow', 'figure', 'filetree', 'footnote', 'heading', 'image', 'ingress', 'list', 'note', 'notes',
  'paragraph', 'pullquote', 'section', 'steps', 'tabs', 'terminal', 'toc'];
/** Drawn as a table on Web and as rows of text elsewhere. */
const TEXT_ELSEWHERE = ['table'];

test('all 46 examples are here, and each has words to find or a reason why not', () => {
  assert.equal(Object.keys(EXAMPLES).length, 46);
  assert.deepEqual(Object.keys(EXAMPLES).filter((name) => !EXAMPLES[name].words.length), Object.keys(WORDLESS));
  for (const [name, { block }] of Object.entries(EXAMPLES)) assert.equal(block.type, name);
});

test('the log says how many of the examples show all their words on each surface', () => {
  const worded = Object.values(EXAMPLES).filter(({ words }) => words.length);
  const whole = (/** @type {(page: any) => string} */ draw) => worded.filter(({ block, words }) => {
    try { return !missing(draw(pageOf(block)), words).length; } catch { return false; }
  }).length;
  const counts = Object.entries(SURFACES).map(([surface, draw]) => [surface, whole(draw)]);
  console.log(`old types: ${counts.map(([surface, n]) => `${surface} ${n}/${worded.length}`).join('; ')}`);
  assert.equal(worded.length, 43);
  for (const [surface, n] of counts) assert.equal(n, worded.length, `${surface}`);
});

for (const [surface, draw] of Object.entries(SURFACES)) {
  test(`${surface}: every example shows all its words in order`, () => {
    const failed = Object.entries(ALL).filter(([, { words }]) => words.length).flatMap(([name, { block, words }]) => {
      let lost;
      try { lost = missing(draw(pageOf(block)), words); } catch (error) { lost = [`threw ${error.message}`]; }
      return lost.length ? [`${name}: ${lost.join(' | ')}`] : [];
    });
    assert.deepEqual(failed, [], `${failed.length} of ${Object.keys(ALL).length - 3} lose words on ${surface}`);
  });
}

test('a block with no words says so to a reader, except a divider, which is a rule', () => {
  const { divider, ...others } = WORDLESS;
  for (const [name, { why, says }] of Object.entries(others)) {
    for (const [surface, draw] of Object.entries(SURFACES)) {
      const text = draw(pageOf(EXAMPLES[name].block)).trim();
      assert.equal(text, says, `${name} on ${surface} (${why})`);
    }
  }
  const page = pageOf(EXAMPLES.divider.block);
  assert.match(renderPageShape(page).html, divider.web);
  assert.match(SURFACES.terminal(page), divider.terminal);
  assert.doesNotMatch(emailOf(page), /data-block-id="old"/, 'Email has no rule, and its preview tells the author');
});

test('a reader is told when more than words was there, and only then', () => {
  for (const [name, { block }] of Object.entries(ALL)) {
    for (const [surface, draw] of Object.entries(SURFACES)) {
      const plain = WHOLE.includes(name) || (TEXT_ELSEWHERE.includes(name) && /page|live|editor/.test(surface));
      assert.equal(SAYS.test(draw(pageOf(block))), !plain, `${name} on ${surface}`);
    }
  }
});

test('links stay links, and only the safe ones', () => {
  const block = { type: 'x-news', title: 'Read on', text: [
    { type: 'text', value: 'See ' },
    { type: 'link', href: 'https://example.com/a', children: [{ type: 'text', value: 'this' }] },
    { type: 'text', value: ' or ' },
    { type: 'text', value: 'that', marks: [{ type: 'link', href: 'javascript:alert(1)' }] }] };
  const page = pageOf(block);
  for (const html of [renderPageShape(page).html, emailOf(page)]) {
    const { document } = new JSDOM(html).window;
    const links = [...document.querySelectorAll('[data-block=old] a, [data-block-id=old] a')];
    assert.deepEqual(links.map((a) => [a.textContent, a.getAttribute('href')]), [['this', 'https://example.com/a']]);
    assert.doesNotMatch(html, /javascript:/);
  }
  assert.match(SURFACES.terminal(page), /https:\/\/example\.com\/a/);
});

test('ids, addresses of files, stored JSON, settings and field names never reach a reader', () => {
  const block = { type: 'x-secret_kind', title: 'Shown', name: 'usr_0042', value: '{"token":"t0p"}',
    label: 'https://private.example/a', text: '0f8fad5b-d9cb-469f-a165-70867728950e', mode: 'dark',
    src: 'https://private.example/b.mp4', assetRef: 'image-77', comment: 'Do not publish',
    children: [{ id: 'in-1', type: 'x-inner', caption: 'Also shown', payload: { raw: 1 } }] };
  for (const [surface, draw] of Object.entries(SURFACES)) {
    const text = draw(pageOf(block));
    assert.deepEqual(missing(text, ['Shown', 'Also shown']), [], surface);
    assert.doesNotMatch(text, /usr_|token|private|0f8fad|image-77|dark|publish|in-1|raw|x-|secret|payload/i, surface);
    assert.doesNotMatch(text, /undefined|\[object/, surface);
  }
});

test('a section on the published page keeps its blocks as blocks', () => {
  const block = { type: 'section', title: 'Part one', blocks: [{ type: 'heading', level: 3, text: 'Inside' },
    { type: 'image', src: 'https://example.com/a.png', alt: 'A map' }, { type: 'chart', caption: 'Growth' }] };
  const { document } = new JSDOM(renderPageShape(pageOf(block)).html).window;
  const root = document.querySelector('[data-block=old]');
  assert.equal(root.querySelector('h3').textContent, 'Inside');
  assert.equal(root.querySelector('img').alt, 'A map');
  assert.deepEqual([...root.querySelectorAll('p')].map((p) => p.textContent),
    ['Part one', 'Growth\nChart, shown as text only.']);
  // The other surfaces give its words in order, and say that a picture was there.
  assert.equal(SURFACES.email(pageOf(block)),
    'Part one\nInside\nImage: A map\nGrowth\nSection, shown as text only.');
});

test('a callout shows the blocks PortableDoc keeps after its first paragraph', () => {
  const block = { type: 'callout', title: 'Mind the tide', content: [{ type: 'text', value: 'It turns at six.' }],
    slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Leave by five.' }] }] } };
  const words = ['Mind the tide', 'It turns at six.', 'Leave by five.'];
  for (const [surface, draw] of Object.entries(SURFACES)) {
    assert.deepEqual(missing(draw(pageOf(block)), words), [], surface);
  }
});
