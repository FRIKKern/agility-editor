// A picture file may be stored as it was only when every part of it is known, needed and checked; `clean` is that copy,
// or null when the browser must draw the picture again. Its size and whether it moves are known either way.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pictureMark } from '../src/model/picture-bytes.js';
import { readPicture } from '../src/model/picture-file.js';
import { CAMERA, exif, part, PLACE } from '../test-support/photo-files.mjs';

const bytes = (/** @type {(string | number[] | Uint8Array)[]} */ ...parts) =>
  new Uint8Array(Buffer.concat(parts.map((p) => typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const same = (/** @type {Uint8Array} */ got, /** @type {Uint8Array} */ want) =>
  assert.equal(Buffer.from(got).toString('hex'), Buffer.from(want).toString('hex'));
const SECRET = Buffer.from(`${CAMERA} ${PLACE}`);

const read = (/** @type {Uint8Array} */ b) => {
  const { clean, ...rest } = /** @type {any} */ (readPicture(b));
  return { ...rest, clean: clean && Buffer.from(clean).toString('hex') };
};
const hex = (/** @type {Uint8Array} */ b) => Buffer.from(b).toString('hex');

const SOI = [0xff, 0xd8];
const jfif = (across = 0, down = 0, more = Buffer.alloc(0)) =>
  part(0xe0, Buffer.concat([Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01', 'latin1'), Buffer.from([across, down]), more]));
const FRAME = part(0xc0, Buffer.from([8, 0, 30, 0, 40, 1, 1, 0x11, 0])), TABLE = part(0xdb, Buffer.alloc(65, 3));
const ADOBE = part(0xee, Buffer.from('Adobe\0d\0\0\0\0\x01', 'latin1'));
const SCAN = [0xff, 0xda, 0, 4, 1, 1, 7, 0xff, 0, 8, 0xff, 0xd0, 9, 0xff, 0xd9];
const JPEG = { type: 'image/jpeg', width: 40, height: 30, moving: false };

test('a JPEG keeps what draws it, and loses camera, place, comments, small pictures and what follows', () => {
  const plain = bytes(SOI, jfif(), ADOBE, TABLE, FRAME, SCAN);
  assert.deepEqual(read(plain), { ...JPEG, clean: hex(plain) });
  const dirty = bytes(SOI, jfif(), part(0xe1, exif(1)), part(0xe1, SECRET), part(0xe2, Buffer.from('MPF\0second')),
    part(0xed, SECRET), ADOBE, part(0xfe, SECRET), TABLE, FRAME, SCAN, SOI, SECRET);
  assert.deepEqual(read(dirty), { ...JPEG, clean: hex(plain) });
  const small = Buffer.concat([Buffer.from([1, 1]), SECRET.subarray(0, 3)]);
  for (const start of [jfif(1, 1, SECRET.subarray(0, 3)), jfif(0, 0, SECRET), part(0xe0, Buffer.concat([
    Buffer.from('JFXX\0\x13'), small]))]) {
    assert.deepEqual(read(bytes(SOI, start, TABLE, FRAME, SCAN)),
      { ...JPEG, clean: hex(bytes(SOI, TABLE, FRAME, SCAN)) });
  }
});

test('a JPEG is drawn again when it is turned, has colours of its own, or can’t be followed', () => {
  const garbled = exif(1);
  garbled.writeUInt32LE(9999, 10);
  for (const more of [...[2, 3, 6, 8].map((turn) => part(0xe1, exif(turn))), part(0xe1, garbled),
    part(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01colours')), part(0xee, Buffer.from(`Adobe\0d\0\0\0\0\x01${SECRET}`)),
    part(0xf7, SECRET)]) {
    assert.deepEqual(read(bytes(SOI, more, TABLE, FRAME, SCAN)), { ...JPEG, clean: null });
  }
  const whole = bytes(SOI, jfif(), TABLE, FRAME, SCAN);
  for (let end = 3; end < whole.length; end++) assert.equal(readPicture(whole.subarray(0, end))?.clean, null, `${end}`);
});

const chunk = (/** @type {string} */ name, /** @type {Uint8Array | string | number[]} */ data = '') => {
  const body = Buffer.from(/** @type {any} */ (data)), size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  return Buffer.concat([size, Buffer.from(name), body, Buffer.alloc(4, 1)]);
};
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
const ihdr = (/** @type {number} */ width, /** @type {number} */ height) => {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width);
  data.writeUInt32BE(height, 4);
  return chunk('IHDR', data);
};
const TIFF = exif(1).subarray(6), TURNED = exif(6).subarray(6);

test('a PNG keeps what draws it and loses its texts; one that moves stays moving without its camera data', () => {
  const size = ihdr(40, 30), pixels = chunk('IDAT', 'pixels'), still = { type: 'image/png', width: 40, height: 30,
    moving: false };
  assert.deepEqual(read(bytes(PNG, size, chunk('tEXt', SECRET), chunk('iTXt', SECRET), chunk('tIME', 'now'),
    chunk('vpAg', SECRET), chunk('gAMA', '1234'), chunk('eXIf', TIFF), pixels, chunk('IEND'), SECRET)),
  { ...still, clean: hex(bytes(PNG, size, chunk('gAMA', '1234'), pixels, chunk('IEND'))) });
  for (const more of [chunk('iCCP', 'c'), chunk('eXIf', TURNED), chunk('gAMA', SECRET),
    chunk('tRNS', Buffer.alloc(300)), chunk('XXXX', SECRET)]) {
    assert.deepEqual(read(bytes(PNG, size, more, pixels, chunk('IEND'))), { ...still, clean: null });
  }
  const plays = chunk('acTL', '12345678'), moving = { ...still, moving: true };
  assert.deepEqual(read(bytes(PNG, size, plays, chunk('eXIf', TIFF), pixels, chunk('IEND'))),
    { ...moving, clean: hex(bytes(PNG, size, plays, pixels, chunk('IEND'))) });
  assert.deepEqual(read(bytes(PNG, size, plays, chunk('eXIf', TURNED), pixels, chunk('IEND'))),
    { ...moving, clean: null });
  assert.deepEqual(read(bytes(PNG, size, plays, pixels)), { ...moving, clean: null }, 'cut short, and still moving');
  assert.equal(readPicture(bytes(PNG, ihdr(25000, 25000), pixels, chunk('IEND')))?.width, 25000);
});

const riff = (/** @type {Uint8Array[]} */ ...parts) => {
  const body = Buffer.concat(parts), head = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  return bytes(head, body);
};
const piece = (/** @type {string} */ name, /** @type {Uint8Array | string | number[]} */ data) => {
  const body = Buffer.from(/** @type {any} */ (data)), size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from(name), size, body, Buffer.alloc(body.length % 2)]);
};
const lossy = piece('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, 40, 0, 30, 0, 7]);
const head = (/** @type {number} */ flags) => piece('VP8X', [flags, 0, 0, 0, 39, 0, 0, 29, 0, 0]);
const frame = (/** @type {Uint8Array[]} */ ...inside) => piece('ANMF', Buffer.concat([Buffer.alloc(16), ...inside]));
const LOOP = piece('ANIM', [0, 0, 0, 0, 0, 0]);

test('a WebP loses Exif and XMP and stays moving; what a frame hides is found', () => {
  const still = { type: 'image/webp', width: 40, height: 30, moving: false }, moving = { ...still, moving: true };
  assert.deepEqual(read(riff(lossy)), { ...still, clean: hex(riff(lossy)) });
  const lossless = piece('VP8L', [0x2f, 39, 0x40, 7, 0, 9]);
  assert.deepEqual([read(riff(lossless)).width, read(riff(lossless)).height], [40, 30]);
  assert.deepEqual(read(bytes(riff(head(0x0c), lossy, piece('EXIF', exif(1)), piece('XMP ', SECRET)), SECRET)),
    { ...still, clean: hex(riff(head(0), lossy)) });
  assert.deepEqual(read(riff(head(0x0a), LOOP, frame(lossy), frame(lossy), piece('EXIF', TIFF))),
    { ...moving, clean: hex(riff(head(2), LOOP, frame(lossy), frame(lossy))) });
  for (const parts of [[head(2), LOOP, frame(lossy, piece('XMP ', SECRET))], [head(2), LOOP, frame(lossy, SECRET)],
    [head(0x0a), LOOP, frame(lossy), piece('EXIF', TURNED)], [head(0x22), piece('ICCP', 'c'), LOOP, frame(lossy)],
    [head(2), piece('ANIM', SECRET), frame(lossy)]]) {
    assert.deepEqual(read(riff(...parts)), { ...moving, clean: null });
  }
  assert.deepEqual(read(riff(head(0x20), piece('ICCP', 'c'), lossy)), { ...still, clean: null });
  assert.deepEqual(read(riff(head(2), LOOP, frame(lossy)).subarray(0, 60)), { ...moving, clean: null });
});

test('a GIF keeps its frames and its loop, and nothing else', () => {
  const start = bytes('GIF89a', [40, 0, 30, 0, 0x80, 0, 0], [0, 0, 0, 255, 255, 255]);
  const loop = bytes([0x21, 0xff, 11], 'NETSCAPE2.0', [3, 1, 0, 0, 0]);
  const drawn = bytes([0x21, 0xf9, 4, 0, 100, 0, 0, 0], [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0]);
  const hides = [bytes([0x21, 0xfe, SECRET.length], SECRET, [0]), bytes([0x21, 0x01, SECRET.length], SECRET, [0]),
    bytes([0x21, 0xff, 11], 'XMP DataXMP', [SECRET.length], SECRET, [0]),
    bytes([0x21, 0xff, 11], 'NETSCAPE2.0', [3, 1, 0, 0, SECRET.length], SECRET, [0])];
  const kept = { type: 'image/gif', width: 40, height: 30, moving: true };
  assert.deepEqual(read(bytes(start, ...hides, loop, drawn, ...hides, drawn, [0x3b], SECRET)),
    { ...kept, clean: hex(bytes(start, loop, drawn, drawn, [0x3b])) });
  assert.deepEqual(read(bytes(start, drawn, [0x3b])),
    { ...kept, moving: false, clean: hex(bytes(start, drawn, [0x3b])) });
  assert.deepEqual(read(bytes(start, drawn, drawn)), { ...kept, clean: null });
});

const box = (/** @type {string} */ name, /** @type {(string | number[] | Uint8Array)[]} */ ...inside) => {
  const body = Buffer.from(bytes(...inside)), size = Buffer.alloc(4);
  size.writeUInt32BE(body.length + 8);
  return bytes(size, name, body);
};

test('an AVIF is never stored as it was, and its size is read', () => {
  const ispe = box('ispe', [0, 0, 0, 0, 0, 0, 0, 40, 0, 0, 0, 30]);
  const avif = (/** @type {string} */ brand) => read(bytes(box('ftyp', brand, [0, 0, 0, 0], 'mif1'),
    box('meta', [0, 0, 0, 0], ispe), box('mdat', 'pixels')));
  assert.deepEqual(avif('avif'), { type: 'image/avif', width: 40, height: 30, moving: false, clean: null });
  assert.deepEqual(avif('avis'), { type: 'image/avif', width: 40, height: 30, moving: true, clean: null });
  assert.deepEqual(read(bytes(box('ftyp', 'avif', [0, 0, 0, 0]), box('mdat', 'pixels'))),
    { type: 'image/avif', width: 0, height: 0, moving: false, clean: null });
});

test('other bytes are no picture, and the same bytes have the same mark', () => {
  for (const other of ['', 'Not a picture.', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'RIFF1234WAVE']) {
    assert.equal(readPicture(bytes(other)), null, other);
  }
  assert.equal(pictureMark(bytes('abc')), pictureMark(bytes('abc')));
  assert.notEqual(pictureMark(bytes('abc')), pictureMark(bytes('acb')));
});
