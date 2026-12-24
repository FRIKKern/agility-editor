// "Stop filling this block" when the field shows nothing: the block's own words or picture come back. What counts is
// what the page draws of it in that block, not what the value looks like.
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawsField } from '../canvas/field-drawn.js';
import { blockHtml } from '../canvas/page-render.js';
import { hasText } from '../model/block-words.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { FILLED, keptValue } from '../ops/kept-value.js';

const paragraph = (content, more = {}) => ({ blocks: [{ type: 'paragraph', content, ...more }] });
/** `mode` null: the binding names none. @param {any} set @param {string | null} [mode] @returns {any} */
const bound = (set, mode = 'rich') =>
  ({ id: 'p', type: 'paragraph', ...set, binding: { field: 'lead', ...(mode && { mode }) } });
/** The block as it is stored after Stop filling. @param {any} from @param {unknown} value */
function stopped(from, value) {
  const { binding, ...block } = from, values = { lead: value };
  const kept = drawsField(from, values, []) ? keptValue(from, values) : null;
  if (!kept) return block;
  const next = { ...block };
  for (const slot of FILLED) if (Object.hasOwn(kept, slot)) next[slot] = kept[slot]; else delete next[slot];
  return next;
}
const html = (block, value) => blockHtml(liveReaderBlock(block, [], { lead: value }), [], new Set(), undefined);
const drawn = (block, value) => html(block, value).replace(/<[^>]*>/g, '');
/** The words, and each picture and link. */
const looks = (block, value) => [drawn(block, value), html(block, value).match(/ (?:src|href|alt)="[^"]*"/g)];

for (const [name, value] of /** @type {[string, any][]} */ ([
  ['a version and no blocks', { version: 1, blocks: [] }],
  ['a format, a version and no blocks', { format: 'portable-doc', version: 1, blocks: [] }],
  ['an empty paragraph with align', paragraph([], { align: 'center' })],
  ['an empty paragraph with tone', paragraph([], { tone: 'lead' })],
  ['an empty paragraph with attrs', paragraph([], { attrs: { textAlign: 'left', level: null } })],
  ['strong without words', paragraph([{ type: 'strong', children: [] }])],
  ['a link without words', paragraph([{ type: 'link', href: 'https://example.org', children: [] }])],
  ['a link mark on no words', paragraph([{ type: 'text', text: '', marks: [{ type: 'link', href: '/a' }] }])],
  ['inline code without words', paragraph([{ type: 'code', value: '' }])],
  ['only a line break', paragraph([{ type: 'hardBreak' }])],
  ['an empty list with ordered: false', { blocks: [{ type: 'list', ordered: false, items: [] }] }],
  ['an empty paragraph with style: normal', paragraph([], { style: 'normal' })],
  ['an empty block as Sanity keeps it', { blocks: [{ _type: 'block', _key: 'a1', style: 'normal',
    markDefs: [{ _key: 'l1', _type: 'link', href: 'https://example.org' }],
    children: [{ _type: 'span', _key: 'a2', text: '', marks: ['l1'] }] }] }],
  ['only a picture', { blocks: [{ type: 'image', src: '/map.png' }] }],
  ['only a divider', { blocks: [{ type: 'divider' }] }],
  ['an empty chip', paragraph([{ type: 'mention', id: 'u1' }])],
  ['a kind of content not known here', { blocks: [{ type: 'map-of-ours', at: [59, 10] }] }],
])) {
  test(`${name}: the block’s own words come back`, () => {
    const block = bound({ text: 'Own words' });
    assert.equal(hasText(drawn(block, value)), false, 'the field shows nothing');
    assert.deepEqual(stopped(block, value), { id: 'p', type: 'paragraph', text: 'Own words' });
  });
}

test('a description without an address takes no picture away, wherever the block has its own', () => {
  const own = { src: '/own.png', alt: 'Own picture' };
  for (const type of ['figure', 'image', 'video']) for (const mode of ['media', null]) {
    for (const set of [own, { content: own }, { content: '/own.png' }, { child: own }]) {
      const { binding, ...block } = { ...bound(set, mode), type };
      assert.deepEqual(stopped({ ...block, binding }, { alt: 'Another' }), block, JSON.stringify([type, mode, set]));
    }
  }
});

test('an address no edit may write takes nothing away from a picture, a film, a sound or an embed', () => {
  for (const type of ['media', 'video', 'embed', 'audio', 'figure']) for (const mode of ['media', null]) {
    const { binding, ...block } = { ...bound({ src: '/own.png', alt: 'Own picture' }, mode), type };
    for (const value of ['javascript:alert(1)', 'java\nscript:alert(1)', '//example.org/a.png', 'data:text/html,a',
      { type: 'image', alt: 'Another' }, { _type: 'image' }, { type: 'image', src: '' },
      { type: 'image', src: 'javascript:alert(1)' }]) {
      assert.deepEqual(stopped({ ...block, binding }, value), block, JSON.stringify([type, mode, value]));
    }
  }
  const { binding, ...media } = { ...bound({ src: '/own.png' }, null), type: 'media' };
  for (const words of ['Note: words', 'NB:important', 'kl:12', 'Words'])
    assert.equal(stopped({ ...media, binding }, words).content, words, 'words are drawn there, and stay');
  for (const address of ['JavaScript:alert(1)', 'app://open', ' data:text/html,a', 'https://exa mple.org'])
    assert.deepEqual(stopped({ ...media, binding }, address), media, address);
});

test('the field’s words stay also when a label, a name or a title in the block says the same', () => {
  const words = { heading: 'heading', paragraph: 'text', 'rich-text': 'text', quote: 'text', callout: 'text',
    card: 'text', media: 'text', embed: 'text', audio: 'text', table: 'text', custom: 'text' };
  for (const [type, slot] of Object.entries(words)) for (const key of ['label', 'name', 'title', 'caption']) {
    const formatted = paragraph([{ type: 'text', text: 'Price list', marks: [{ type: 'italic' }] }]);
    const values = ['paragraph', 'rich-text', 'quote'].includes(type) ? ['Price list', formatted] : ['Price list'];
    for (const own of [{ [slot]: 'Old' }, {}]) for (const value of values) {
      const from = { ...bound({ ...own, [key]: 'Price list' }, null), type }, to = stopped(from, value);
      assert.deepEqual(looks(to), looks(from, value), JSON.stringify([type, key, own, value]));
      if (type === 'heading' && value === 'Price list') assert.equal(to.heading, value);
      if (type === 'paragraph') assert.deepEqual(to.text ?? to.content, value);
    }
  }
});

test('a title the page draws beside the field’s place doesn’t count as the field’s', () => {
  const { binding, ...block } = { ...bound({ title: 'Title', text: 'Own words' }), type: 'callout' };
  for (const value of [{ blocks: [] }, { blocks: [{ type: 'image', src: '/map.png' }] }])
    assert.deepEqual(stopped({ ...block, binding }, value), block);
});

test('every kind of block shows after Stop filling what it showed before, or what it had itself', () => {
  const own = { paragraph: { text: 'Own' }, 'rich-text': { text: 'Own' }, heading: { heading: 'Own' },
    quote: { text: 'Own' }, callout: { title: 'Title' }, media: { src: '/own.png', alt: 'Own' },
    embed: { title: 'Own' }, audio: { src: '/own' },
    figure: { src: '/own.png', alt: 'Own', caption: 'Caption' }, image: { content: { src: '/own.png' } },
    card: { title: 'Own' }, table: { rows: [['Own']] }, action: { label: 'Own', href: '/own' },
    custom: { text: 'Own' } };
  const words = { type: 'text', text: 'Rich' }, picture = { type: 'image', src: '/map.png' };
  let kept = 0;
  const values = ['Words', 'https://example.org/a.png', '/a.png', ' ', paragraph([words]), { blocks: [picture] },
    { blocks: [picture, ...paragraph([words]).blocks] }, { src: '/new.png' }, { src: '/new.png', alt: 'New' }, 5, true];
  for (const [type, set] of Object.entries(own)) for (const value of values) {
    const from = { ...bound(set, null), type }, { binding, ...block } = from, to = stopped(from, value);
    const same = JSON.stringify(to) === JSON.stringify(block);
    if (!same) kept++;
    assert.deepEqual(looks(to), looks(same ? block : from, value), JSON.stringify([type, value]));
  }
  assert.ok(kept >= 40, `${kept} kept what the field showed`);
});

test('any text value: what was drawn stays, and where nothing was drawn the own words come back', () => {
  let seed = 11, shown = 0, nothing = 0;
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const one = (list) => list[pick(list.length)];
  const words = () => one(['', ' ', '\u00a0', '\u200b', 'Words', 'More']);
  const settings = () => Object.fromEntries([['align', 'left'], ['tone', 'lead'], ['style', 'normal'], ['level', 2],
    ['version', 1], ['ordered', false], ['attrs', { textAlign: 'left' }], ['own', 'setting']].filter(() => !pick(5)));
  /** @returns {any} */
  const inline = (depth) => one([
    () => ({ type: 'text', text: words(), marks: one([[], [{ type: 'italic' }], ['strong']]) }),
    () => ({ type: 'text', value: words() }), () => ({ type: 'hardBreak' }), () => ({ type: 'code', value: words() }),
    () => ({ type: one(['strong', 'em', 'link']), href: '/a', children: depth ? list(inline, depth - 1) : [] }),
  ])();
  const list = (make, depth) => Array.from({ length: pick(3) }, () => ({ ...make(depth), ...settings() }));
  const block = (depth) => one([() => ({ type: 'paragraph', content: list(inline, depth) }),
    () => ({ type: 'heading', text: words() }), () => ({ type: 'list', items: list(inline, depth) }),
    () => ({ _type: 'block', children: list(inline, depth) })])();
  for (let round = 0; round < 4000; round++) {
    const value = { ...settings(), blocks: list(block, 2) }, from = bound({ text: 'Own words' });
    const was = drawn(from, value), now = drawn(stopped(from, value), undefined), say = JSON.stringify(value);
    if (hasText(was)) { shown++; assert.equal(now, was, say); } else { nothing++; assert.equal(now, 'Own words', say); }
  }
  assert.ok(shown > 500 && nothing > 500, `${shown} shown and ${nothing} not`);
});
