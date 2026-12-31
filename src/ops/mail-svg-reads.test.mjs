import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import { decode } from './mail-entities.js';
import { svgImages } from './mail-svg.js';

// Taken before any test plants anything, so restoring never goes through a planted member.
const getOwn = Object.getOwnPropertyDescriptor, define = Object.defineProperty, remove = Reflect.deleteProperty;

const HTML = '<img src="early.svg"><tr data-block-id="logo"><img src="/a/logo.SVG?v=1#x"></tr>'
  + '<tr data-block-id="photo"><img src="/a/photo.png"><img src="/a/x.svgz"></tr>'
  + '<tr data-block-id="a&amp;b&#150;&#x41;&#0;"><img src="&#x64;ata:image/svg+xml,%3Csvg%3E"></tr>'
  + '<tr data-block-id="logo"><img src="b.svg"></tr><tr data-block-id=""><img src="c.svg"></tr>'
  + '<tr data-block-id="icon"><img src="c.png?f=.svg"><img src="d.svg&#35;frag"><img src="e.svg"></tr>';
const WANT = ['logo', 'a&b–A�', 'icon'];

/** The function as it stood, run with untouched built-ins: what each answer must equal. @param {unknown} html */
function before(html) {
  if (typeof html !== 'string') return [];
  const parts = /data-block-id=\x22([^\x22]*)\x22|<img src=\x22([^\x22]*)\x22/g, ids = new Set();
  const isSvg = (src) => /\.svg$/i.test(src.split(/[?#]/)[0]) || /^data:image\/svg/i.test(src);
  let blockId = '';
  for (const [, id, src] of html.matchAll(parts)) {
    if (id !== undefined) blockId = decode(id);
    else if (blockId && isSvg(decode(src))) ids.add(blockId);
  }
  return [...ids];
}

/**
 * Plants each [object, key, descriptor] for one call of svgImages, then puts every original back.
 * @param {(hit: (name: string) => void) => [object, PropertyKey, PropertyDescriptor][]} plants
 * @param {unknown} html
 */
function plantedCall(plants, html) {
  const state = { hits: 0, names: '' };
  const hit = (/** @type {string} */ name) => { state.hits++; state.names += `${name} `; };
  const list = plants(hit), saved = [];
  for (let i = 0; i < list.length; i++) saved[i] = getOwn(list[i][0], list[i][1]);
  const length = getOwn(Array.prototype, 'length');
  let result;
  try {
    for (let i = 0; i < list.length; i++) define(list[i][0], list[i][1], list[i][2]);
    try {
      result = svgImages(html);
    } catch (error) {
      result = error;
    }
  } finally {
    for (let i = list.length - 1; i >= 0; i--) {
      if (saved[i]) define(list[i][0], list[i][1], saved[i]);
      else remove(list[i][0], list[i][1]);
    }
    define(Array.prototype, 'length', length);
  }
  return { result, hits: state.hits, names: state.names };
}

/** A configurable method that counts its calls and answers `answer`. */
const trap = (hit, name, answer) => ({ configurable: true, writable: true,
  value: function planted() { hit(name); return answer; } });
/** A configurable accessor that counts its reads and writes. */
const accessor = (hit, name, answer) => ({ configurable: true,
  get() { hit(`get ${name}`); return answer; }, set() { hit(`set ${name}`); } });

test('a replaced RegExp member, species or flag changes no id, and none of them runs', () => {
  const { result, hits, names } = plantedCall((hit) => [
    [RegExp.prototype, 'exec', trap(hit, 'exec', null)],
    [RegExp.prototype, 'test', trap(hit, 'test', false)],
    [RegExp.prototype, Symbol.matchAll, trap(hit, '@@matchAll', [][Symbol.iterator]())],
    [RegExp.prototype, Symbol.replace, trap(hit, '@@replace', '')],
    [RegExp.prototype, Symbol.split, trap(hit, '@@split', [''])],
    [RegExp.prototype, 'flags', accessor(hit, 'flags', '')],
    [RegExp.prototype, 'global', accessor(hit, 'global', false)],
    [RegExp, Symbol.species, accessor(hit, '@@species', undefined)],
  ], HTML);
  deepEqual(result, WANT);
  equal(names, '');
  equal(hits, 0);
});

test('a replaced String or Number member, or a planted String splitter, changes no id', () => {
  const { result, hits, names } = plantedCall((hit) => [
    [String.prototype, 'matchAll', trap(hit, 'matchAll', [][Symbol.iterator]())],
    [String.prototype, 'replace', trap(hit, 'replace', '')],
    [String.prototype, 'split', trap(hit, 'split', [''])],
    [String.prototype, 'slice', trap(hit, 'slice', '')],
    [String.prototype, 'charCodeAt', trap(hit, 'charCodeAt', 0)],
    [String.prototype, Symbol.split, trap(hit, 'String @@split', [''])],
    [String, 'fromCodePoint', trap(hit, 'fromCodePoint', '')],
    [Number, 'parseInt', trap(hit, 'parseInt', 0)],
  ], HTML);
  deepEqual(result, WANT);
  equal(names, '');
  equal(hits, 0);
});

test('a replaced Set, Map, Array, Object or Reflect member, or a planted prototype key, changes no id', () => {
  const { result, hits, names } = plantedCall((hit) => [
    [Set.prototype, 'add', trap(hit, 'Set add', undefined)],
    [Set.prototype, 'has', trap(hit, 'Set has', true)],
    [Set.prototype, Symbol.iterator, trap(hit, 'Set @@iterator', [][Symbol.iterator]())],
    [Map.prototype, 'get', trap(hit, 'Map get', '')],
    [Array.prototype, Symbol.iterator, trap(hit, 'Array @@iterator', [][Symbol.iterator]())],
    [Array.prototype, '0', accessor(hit, 'Array 0', 'polluted')],
    [Array.prototype, '1', accessor(hit, 'Array 1', 'polluted')],
    [Object.prototype, 'amp', accessor(hit, 'Object amp', 'polluted')],
    [Object.prototype, '150', accessor(hit, 'Object 150', 'polluted')],
    [Object, 'defineProperty', trap(hit, 'defineProperty', undefined)],
    [Reflect, 'apply', trap(hit, 'Reflect.apply', null)],
  ], HTML);
  deepEqual(result, WANT);
  equal(names, '');
  equal(hits, 0);
});

test('answers as before for valid HTML, and a non-string, String object or proxy is no HTML, with no trap', () => {
  deepEqual(svgImages(HTML), WANT);
  deepEqual(svgImages(HTML), before(HTML));
  const pieces = ['<tr data-block-id="', '"', '<img src="', 'a', 'B', '.svg', '.SVG', '?', '#', '&amp;', '&#35;',
    '&#x3F;', '&#150;', '&#0;', '&#x110000;', '&#xD800;', '&lt;', '&ThickSpace;', 'data:image/svg', '&#9999999999;'];
  let seed = 7;
  for (let round = 0; round < 2000; round++) {
    let html = '';
    for (let n = 0; n < 24; n++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      html += pieces[seed % pieces.length];
    }
    deepEqual(svgImages(html), before(html), html);
  }
  let traps = 0;
  const handler = new Proxy({}, { get: () => () => { traps++; throw new Error('trap'); } });
  for (const value of [undefined, null, 1, new String(HTML), [HTML], new Proxy({}, handler)])
    deepEqual(svgImages(value), []);
  equal(traps, 0);
});
