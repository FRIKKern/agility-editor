// What a new picture brings with it: its own size, its turn when many are chosen at once, and a file laid out in one
// of the less common ways.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { mount, picture, sources, START, url } from '../../test-support/picture-panel.mjs';
import { readPicture } from '../model/picture-file.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { unreadable } from './image-file.js';

const big = (/** @type {number[]} */ ...all) => all.flatMap((n) => [0, 0, n >>> 8, n & 255]);
const text = (/** @type {string} */ words) => [...Buffer.from(words)];
const ispe = [...big(20), ...text('ispe'), ...big(0, 900, 1200)];
/** @param {number[]} meta how its last part begins */
const avif = (meta) => new Uint8Array([...big(16), ...text('ftypavif'), ...big(0), ...meta, ...ispe]);
const AVIF = Buffer.from(avif([...big(8 + ispe.length), ...text('meta')]));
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

test('a photo that can’t be opened lets the one behind it in', async () => {
  const i = mount();
  let fails = () => {};
  Object.assign(i.window, { createImageBitmap: () => new Promise((_, no) => { fails = () => no(new Error('no')); }) });
  await i.choose(AVIF, 'a.avif', 'image/avif');
  i.select('two');
  assert.equal(await i.choose(picture(2)), -1);
  fails();
  await setTimeout(30);
  await i.open(0);
  assert.deepEqual([i.block('img').src, i.block('two').src], ['/old.png', url(picture(2))]);
  i.select('img');
  assert.equal(i.said(), unreadable('a.avif'));
});

test('a photo given up lets go of its picture, its canvas and its minute at once', async () => {
  const i = mount(), canvases = new Set(), timers = new Set(), { window } = i;
  const start = window.setTimeout.bind(window), stop = window.clearTimeout.bind(window);
  let open = 0;
  Object.assign(window, {
    setTimeout: (run, ms) => { const id = start(run, ms); if (ms === 60000) timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); stop(id); },
    createImageBitmap: async () => ({ width: 900, height: 1200, close() { open = 0; }, open: ++open }),
  });
  // Drawn, and then never written as a file.
  window.HTMLCanvasElement.prototype.getContext = function context() {
    canvases.add(this);
    return { drawImage() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) };
  };
  window.HTMLCanvasElement.prototype.toBlob = () => {};
  await i.choose(AVIF, 'a.avif', 'image/avif');
  assert.deepEqual([open, canvases.size, [...canvases][0].width, timers.size], [1, 1, 900, 1]);
  i.type('src', 'https://a.example/b.png');
  await setTimeout(0);
  assert.deepEqual([open, [...canvases][0].width, timers.size], [0, 0, 0]);
});

test('an AVIF whose last part runs to the end of the file, or states its length in 64 bits, can be read', () => {
  for (const meta of [[...big(0), ...text('meta')], [...big(1), ...text('meta'), ...big(0, 16 + ispe.length)]]) {
    const read = readPicture(avif(meta));
    assert.deepEqual([read?.width, read?.height], [900, 1200]);
  }
});
