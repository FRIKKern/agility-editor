import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import {
  ANCHOR_LONG_ERROR, ANCHOR_SHAPE_ERROR, anchorIssue, anchorOf, anchorShapeIssue, deadAnchorLinks, headingTargets,
  suggestAnchor, uniqueAnchors,
} from './heading-anchor.js';

const specs = { id: 'h-specs', type: 'heading', heading: 'Specifications', anchor: 'specs' };
const faq = { id: 'h-faq', type: 'heading', heading: 'Questions', anchor: { slug: 'faq' } };
const plain = { id: 'h-plain', type: 'heading', heading: 'Ship dates' };
const see = (href, id = 'a1') => ({ id, type: 'action', label: 'See the specs', href });

test('a link target is read from anchor or anchor.slug, and only a well-shaped name marks a heading', () => {
  deepEqual([specs, faq, plain, null].map(anchorOf), ['specs', 'faq', '', '']);
  deepEqual(['', 'specs', 'spesifikasjoner-ø', 'a_b-2'].map(anchorShapeIssue), ['', '', '', '']);
  deepEqual(['has space', '-lead', '#specs', 'a"b'].map(anchorShapeIssue), Array(4).fill(ANCHOR_SHAPE_ERROR));
  equal(anchorShapeIssue('a'.repeat(65)), ANCHOR_LONG_ERROR);
  const bad = { ...plain, id: 'bad', anchor: 'two words' };
  deepEqual(headingTargets([specs, faq, plain, bad, { ...see('#x'), anchor: 'x' }]),
    [{ id: 'h-specs', slug: 'specs', words: 'Specifications' }, { id: 'h-faq', slug: 'faq', words: 'Questions' }]);
});

test('a name another heading or the page uses is refused in plain words; the heading itself may keep its own', () => {
  const blocks = [specs, faq, plain];
  equal(anchorIssue('specs', blocks, 'prod', 'h-plain'),
    'Heading “Specifications” already uses #specs. Pick another link target.');
  equal(anchorIssue('prod', blocks, 'prod', 'h-plain'), 'The page itself is #prod. Pick another link target.');
  equal(anchorIssue('specs', blocks, 'prod', 'h-specs'), '');
  equal(anchorIssue('', blocks, 'prod', 'h-plain'), '');
  deepEqual([...uniqueAnchors([specs, { ...specs, id: 'twin' }, faq], 'prod')], ['faq']);
  deepEqual([...uniqueAnchors([specs, faq], 'faq')], ['specs']);
});

test('the suggested name comes from the words and steps past a name in use', () => {
  equal(suggestAnchor('Ship dates', [plain], 'prod', 'h-plain'), 'ship-dates');
  equal(suggestAnchor('Café & Crème — Øl!', [], 'prod', 'x'), 'cafe-creme-øl');
  equal(suggestAnchor('Specs', [specs], 'prod', 'h-plain'), 'specs-2');
  equal(suggestAnchor('Prod', [], 'prod', 'x'), 'prod-2');
  equal(suggestAnchor('!!!', [], 'prod', 'x'), '');
  equal([...suggestAnchor('word '.repeat(40), [], 'prod', 'x')].length <= 61, true);
});

test('a link to a missing or shared name is dead; the page top, a bound link and a live name are not', () => {
  const blocks = [specs, faq, { ...plain, anchor: 'dup' }, { ...plain, id: 'twin', anchor: 'dup' },
    see('#specs', 'ok'), see('#faq', 'ok2'), see('#', 'top'), see('#prod', 'page'), see('/specs', 'path'),
    see('#p-specs', 'gone'), see('#dup', 'shared'), { ...see('#nowhere', 'bound'), binding: { field: 'cta' } },
    { id: 'x', type: 'link', text: 'Read on', href: '#sp%65cs' }];
  deepEqual(deadAnchorLinks(blocks, 'prod'), [
    { blockId: 'gone', href: '#p-specs', label: 'See the specs',
      message: '“See the specs” links to #p-specs, but no heading on this page has that link target.' },
    { blockId: 'shared', href: '#dup', label: 'See the specs',
      message: '“See the specs” links to #dup, but no heading on this page has that link target.' },
  ]);
  deepEqual(deadAnchorLinks([see('#specs')], 'prod').map(({ blockId }) => blockId), ['a1'], 'its heading removed');
});
