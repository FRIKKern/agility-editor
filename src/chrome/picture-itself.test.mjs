// What a new picture brings with it: its own size, its turn when many are chosen at once, and a file laid out in one
// of the less common ways.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { mount, picture, sources, START, url } from '../../test-support/picture-panel.mjs';
import { readPicture } from '../model/picture-file.js';
import { applyBlockPatch } from '../ops/patch-block.js';

const sized = START.map((block) => ({ ...block, width: 1600, height: 900 }));

test('a new picture brings its own size when the old one’s was stored, and only then', async () => {
  const i = mount();
  i.set(sized);
  await i.open(await i.choose(picture(1)));
  assert.deepEqual([i.block().width, i.block().height], [30, 40]);
  const j = mount();
  await j.open(await j.choose(picture(1)));
  assert.deepEqual(Object.keys(j.calls[0].set), ['src', 'alt']);
});

test('one Undo brings the old picture and its size back, also where only plain values can be sent', () => {
  const section = { id: 's1', type: 'section', blocks: [sized[0]] };
  const op = { op: 'patch-block', id: 'img', set: { src: url(picture(1)), alt: '', width: 30, height: 40 } };
  const { section: next, inverse } = applyBlockPatch(section, op);
  assert.deepEqual([next.blocks[0].width, next.blocks[0].height], [30, 40]);
  assert.deepEqual(JSON.parse(JSON.stringify(inverse.set)),
    { src: '/old.png', alt: 'An old boat', width: 1600, height: 900 });
  assert.deepEqual(applyBlockPatch(next, inverse).section, section);
  for (const width of [0, -3, 2.5, '30', null, NaN])
    assert.throws(() => applyBlockPatch(section, { op: 'patch-block', id: 'img', set: { width } }), /width/);
});

test('photos chosen for many blocks are opened one at a time, and each finds its own', async () => {
  const i = mount(), blocks = Array.from({ length: 5 }, (_, n) => ({ ...START[0], id: n ? `b${n}` : 'img' }));
  i.set(blocks);
  const first = await i.choose(picture(0));
  for (let n = 1; n < 5; n++) {
    i.select(`b${n}`);
    assert.equal(await i.choose(picture(n)), -1, 'not opened while another one is');
  }
  i.set(blocks.filter(({ id }) => id !== 'b2')); // its turn is passed over
  i.type('src', 'https://a.example/b.png'); // and so is b4's
  await i.open(first);
  await i.open(first + 1);
  await i.open(first + 2);
  assert.deepEqual(sources(i), [0, 1, 3].map((n) => url(picture(n))));
});

test('one that is given up lets the next one in at once', async () => {
  const i = mount();
  await i.choose(picture(1));
  await i.open(await i.choose(picture(2)));
  assert.deepEqual(sources(i), [url(picture(2))]);
  await setTimeout(0);
});

test('an AVIF whose last part runs to the end of the file, or states its length in 64 bits, can be read', () => {
  const big = (/** @type {number[]} */ ...all) => all.flatMap((n) => [0, 0, n >>> 8, n & 255]);
  const text = (/** @type {string} */ words) => [...Buffer.from(words)];
  const ispe = [...big(20), ...text('ispe'), ...big(0, 900, 1200)];
  const start = [...big(16), ...text('ftypavif'), ...big(0)];
  for (const meta of [[...big(0), ...text('meta')], [...big(1), ...text('meta'), ...big(0, 16 + ispe.length)]]) {
    const read = readPicture(new Uint8Array([...start, ...meta, ...ispe]));
    assert.deepEqual([read?.width, read?.height], [900, 1200]);
  }
});
