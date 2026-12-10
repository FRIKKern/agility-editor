import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../../src/model/m1-page.js';
import { namesAudit, saysType, saysWords, wordsOf } from './ax-said.mjs';

const TEXT = 'Start with a shape. See how it fits on a wide or compact page.';
// The repo's 48-grapheme cut of TEXT, at a word and with a plain cut, and a cut that keeps too little.
const CUT = 'Start with a shape. See how it fits on a…';
const PLAIN = 'Start with a shape. See how it fits on a wide or…';

test('a name says its words whole, before or after its type, between word edges', () => {
  for (const name of ['Hero', 'Heading block: Hero', 'Hero, Heading block', '  Heading block,\n Hero ']) {
    assert.equal(saysWords(name, 'Hero'), true, name);
  }
  for (const name of ['Heroes', 'Superhero', 'Her', '', 'Heading block']) assert.equal(saysWords(name, 'Hero'), false);
  assert.equal(saysWords('Hero', ''), false, 'no words are never said');
});

test('a name says long words cut short to a start of them and "…"', () => {
  for (const name of [CUT, `Paragraph block: ${CUT}`, `${CUT}, Paragraph block`, PLAIN, TEXT]) {
    assert.equal(saysWords(name, TEXT), true, name);
  }
  for (const name of ['Start with a shape…', 'Paragraph block: Start…',
    'Paragraph block: tart with a shape. See how…', 'Start with a shape. See how it fits in a…',
    'Start with a shape. See how it fits on a']) {
    assert.equal(saysWords(name, TEXT), false, name);
  }
});

test('a type is said in the name or the role description', () => {
  assert.equal(saysType('heading', 'Hero Heading block'), true);
  assert.equal(saysType('figure', 'Figure Image block'), true);
  assert.equal(saysType('paragraph', `${CUT} Paragraph block`), true);
  assert.equal(saysType('heading', 'Hero '), false);
  assert.equal(saysType('rich-text', 'Rich text block: Notes'), true);
});

const PAGE = createM1Page();
const ROLES = { h1: 'Heading block', p1: 'Paragraph block', img: 'Image block', a1: 'Action block' };
/** @param {Record<string, Partial<{ name: string, roledescription: string }>>} [change] */
const said = (change = {}) => new Map(PAGE.blocks.map(({ id }) => [id, {
  name: wordsOf(PAGE.blocks.find((b) => b.id === id)), roledescription: ROLES[id], description: null,
  selected: false, ...change[id],
}]));
const failing = (/** @type {ReturnType<typeof namesAudit>} */ audit) => audit.blocks
  .filter((b) => !(b.name && b.type && b.words && b.apart)).map((b) => b.block);

test('the M1 names pass as they are, and with the type first and the words cut', () => {
  assert.deepEqual(namesAudit(said(), PAGE.blocks).ok, true);
  const typeFirst = Object.fromEntries(PAGE.blocks.map((b) => [b.id, {
    name: `${ROLES[b.id]}: ${b.id === 'p1' ? CUT : wordsOf(b)}`, roledescription: '' }]));
  assert.deepEqual(namesAudit(said(typeFirst), PAGE.blocks).ok, true);
});

test('planted: an empty name, a shared name, a missing type, and no blocks all fail', () => {
  const empty = namesAudit(said({ img: { name: '' } }), PAGE.blocks);
  assert.deepEqual([empty.ok, failing(empty)], [false, ['img']]);
  const shared = namesAudit(said({ a1: { name: 'Hero' } }), PAGE.blocks);
  assert.deepEqual([shared.ok, failing(shared)], [false, ['h1', 'a1']]);
  const typeless = namesAudit(said({ h1: { roledescription: '' } }), PAGE.blocks);
  assert.deepEqual([typeless.ok, failing(typeless)], [false, ['h1']]);
  const wordless = namesAudit(said({ p1: { name: 'Paragraph' } }), PAGE.blocks);
  assert.deepEqual([wordless.ok, failing(wordless)], [false, ['p1']]);
  assert.equal(namesAudit(new Map(), []).ok, false, 'a canvas with no blocks has nothing to tell apart');
});
