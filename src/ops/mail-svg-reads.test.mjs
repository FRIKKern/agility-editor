import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';

import { decode } from './mail-entities.js';
import { svgImages } from './mail-svg.js';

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
