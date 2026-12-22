// What is kept of a picture file: its own data byte for byte, and nothing a camera or a program wrote beside it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pictureMark, readPicture } from '../src/model/picture-file.js';
import { CAMERA, exif, part, PLACE } from '../test-support/photo-files.mjs';

const bytes = (/** @type {(string | number[] | Uint8Array)[]} */ ...parts) =>
  new Uint8Array(Buffer.concat(parts.map((p) => typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const same = (/** @type {Uint8Array} */ got, /** @type {Uint8Array} */ want) =>
  assert.equal(Buffer.from(got).toString('hex'), Buffer.from(want).toString('hex'));
const SECRET = Buffer.from(`${CAMERA} ${PLACE}`);

const SOI = [0xff, 0xd8], JFIF = part(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'));
const COLOUR = part(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01colours', 'latin1'));
const TABLE = part(0xdb, Buffer.alloc(65, 3));
const SCAN = [0xff, 0xda, 0, 4, 1, 1, 7, 0xff, 0, 8, 0xff, 0xd0, 9, 0xff, 0xd9];

test('a JPEG keeps its tables, colours and scan, and loses camera, place, comments and what follows the picture', () => {
  const dirty = bytes(SOI, JFIF, part(0xe1, exif(1)), COLOUR, part(0xe2, Buffer.from('MPF\0second')),
    part(0xed, SECRET), part(0xfe, SECRET), TABLE, SCAN, SOI, SECRET);
  const { clean, ...rest } = readPicture(dirty);
  assert.deepEqual(rest, { type: 'image/jpeg', moving: false, redraw: false, held: false });
  same(clean, bytes(SOI, JFIF, COLOUR, TABLE, SCAN));
  for (const turn of [2, 3, 6, 8]) {
    assert.equal(readPicture(bytes(SOI, part(0xe1, exif(turn)), TABLE, SCAN)).redraw, true, `turned ${turn}`);
  }
  // Cut short: the browser decides what it is, and only a drawn copy may be stored.
  for (let end = 3; end < dirty.length - SECRET.length - 2 - 2; end++) {
    const read = readPicture(dirty.subarray(0, end));
    assert.equal(read.redraw, true, `cut at ${end}`);
  }
});

const chunk = (/** @type {string} */ name, /** @type {Uint8Array | string} */ data = '') => {
  const body = Buffer.from(/** @type {any} */ (data)), size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  return Buffer.concat([size, Buffer.from(name), body, Buffer.alloc(4, 1)]);
};
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];

test('a PNG keeps what draws it and loses its texts; one that moves is known', () => {
  const dirty = bytes(PNG, chunk('IHDR', 'size'), chunk('tEXt', SECRET), chunk('iTXt', SECRET), chunk('tIME', 'now'),
    chunk('vpAg', SECRET), chunk('iCCP', 'colours'), chunk('IDAT', 'pixels'), chunk('IEND'), SECRET);
  const read = readPicture(dirty);
  assert.deepEqual([read.type, read.moving, read.redraw], ['image/png', false, false]);
  same(read.clean, bytes(PNG, chunk('IHDR', 'size'), chunk('iCCP', 'colours'), chunk('IDAT', 'pixels'), chunk('IEND')));
  assert.equal(readPicture(bytes(PNG, chunk('eXIf', exif(1)), chunk('IDAT', 'p'), chunk('IEND'))).redraw, true);
  assert.equal(readPicture(bytes(PNG, chunk('acTL', 'plays'), chunk('IDAT', 'p'), chunk('IEND'))).moving, true);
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

test('a WebP loses Exif and XMP, and its length and list of parts follow', () => {
  const head = (/** @type {number} */ flags) => piece('VP8X', [flags, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
  const read = readPicture(riff(head(0x3c), piece('VP8 ', 'pixel'), piece('EXIF', exif(1)), piece('XMP ', SECRET)));
  assert.deepEqual([read.type, read.moving, read.redraw], ['image/webp', false, true]);
  same(read.clean, riff(head(0x30), piece('VP8 ', 'pixel')));
  const xmp = readPicture(riff(head(0x04), piece('VP8L', 'pixels'), piece('XMP ', SECRET)));
  assert.equal(xmp.redraw, false);
  same(xmp.clean, riff(head(0), piece('VP8L', 'pixels')));
  assert.equal(readPicture(riff(head(2), piece('ANIM', 'loop'), piece('ANMF', 'one'))).moving, true);
});

test('a GIF keeps its frames and its loop, and loses comments and other programs’ data', () => {
  const head = bytes('GIF89a', [1, 0, 1, 0, 0x80, 0, 0], [0, 0, 0, 255, 255, 255]);
  const loop = bytes([0x21, 0xff, 11], 'NETSCAPE2.0', [3, 1, 0, 0, 0]);
  const frame = bytes([0x21, 0xf9, 4, 0, 100, 0, 0, 0], [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0]);
  const note = bytes([0x21, 0xfe, SECRET.length], SECRET, [0]);
  const xmp = bytes([0x21, 0xff, 11], 'XMP DataXMP', [SECRET.length], SECRET, [0]);
  const read = readPicture(bytes(head, note, loop, frame, xmp, frame, [0x3b], SECRET));
  assert.deepEqual([read.type, read.moving, read.redraw], ['image/gif', true, false]);
  same(read.clean, bytes(head, loop, frame, frame, [0x3b]));
  assert.equal(readPicture(bytes(head, frame, [0x3b])).moving, false);
});

test('an AVIF with data beside it is drawn again, or held back when it moves', () => {
  const avif = (/** @type {string} */ brand, /** @type {string} */ rest) =>
    readPicture(bytes([0, 0, 0, 20], 'ftyp', brand, [0, 0, 0, 0], 'mif1', rest));
  assert.deepEqual([avif('avif', 'pixels').redraw, avif('avif', 'pixels').held], [false, false]);
  assert.deepEqual([avif('avif', 'Exif').redraw, avif('avif', 'Exif').held], [true, false]);
  assert.deepEqual([avif('avis', 'pixels').moving, avif('avis', 'pixels').held], [true, false]);
  assert.equal(avif('avis', 'rdf+xml').held, true);
});

test('other bytes are no picture, and the same bytes have the same mark', () => {
  for (const other of ['', 'Not a picture.', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'RIFF1234WAVE']) {
    assert.equal(readPicture(bytes(other)), null, other);
  }
  assert.equal(pictureMark(bytes('abc')), pictureMark(bytes('abc')));
  assert.notEqual(pictureMark(bytes('abc')), pictureMark(bytes('acb')));
});
