// Independent OpenType reference for trusted local fonts. Read cmap 4/12/13, hmtx, GPOS pairs or format 0 kern
// in sfnt/TTC files. For SF, use HVAR at optical sizes 17 and 28 (axis minimum and default, so avar is
// identity there) and a linear weight axis. No GSUB, hinting, font fallback or browser line breaking.
import { readFileSync } from 'node:fs';
import { equal, ok } from 'node:assert/strict';
import { positioning } from './type-gpos.mjs';

function variation(data, location) {
  const u16 = at => data.readUInt16BE(at), u32 = at => data.readUInt32BE(at);
  const store = u32(4), map = u32(8);
  equal(data[map], 0);
  const entry = data[map + 1], bits = (entry & 15) + 1, bytes = (entry >> 4) + 1;
  const delta = variationStore(data, store, location);
  return glyph => {
    const code = data.readUIntBE(map + 4 + bytes * Math.min(glyph, u16(map + 2) - 1), bytes);
    return delta(code >>> bits, code % (2 ** bits));
  };
}

function variationStore(data, store, location) {
  const u16 = at => data.readUInt16BE(at), u32 = at => data.readUInt32BE(at);
  equal(u16(store), 1);
  const regions = store + u32(store + 2), axes = u16(regions);
  equal(axes, location.length);
  const factors = Array.from({ length: u16(regions + 2) }, (_, i) => {
    let factor = 1;
    for (let j = 0; j < axes; j++) {
      const at = regions + 4 + 6 * (i * axes + j);
      const [a, peak, b] = [0, 2, 4].map(n => data.readInt16BE(at + n) / 16384);
      const x = location[j];
      if (!peak || x === peak) continue;
      if (x <= a || x >= b) return 0;
      factor *= x < peak ? (x - a) / (peak - a) : (b - x) / (b - peak);
    }
    return factor;
  });
  return (outer, inner) => {
    const block = store + u32(store + 8 + outer * 4);
    const shorts = u16(block + 2), count = u16(block + 4);
    ok(shorts <= count && inner < u16(block));
    let at = block + 6 + 2 * count + inner * (shorts + count), delta = 0;
    for (let j = 0; j < count; j++) {
      delta += factors[u16(block + 6 + 2 * j)] * (j < shorts ? data.readInt16BE(at) : data.readInt8(at));
      at += j < shorts ? 2 : 1;
    }
    return Math.round(delta);
  };
}

function mapping(data) {
  const u16 = at => data.readUInt16BE(at), u32 = at => data.readUInt32BE(at);
  for (let i = 0; i < u16(2); i++) {
    const record = 4 + i * 8, at = u32(record + 4);
    if ((u16(at) !== 12 && u16(at) !== 13) || !(u16(record) === 0 || u16(record) === 3)) continue;
    return char => {
      const code = char.codePointAt(0);
      let lo = 0, hi = u32(at + 12);
      while (lo < hi) {
        const mid = (lo + hi) >>> 1, group = at + 16 + 12 * mid;
        if (code < u32(group)) hi = mid;
        else if (code > u32(group + 4)) lo = mid + 1;
        else return u32(group + 8) + (u16(at) === 13 ? 0 : code - u32(group));
      }
      return 0;
    };
  }
  for (let i = 0; i < u16(2); i++) {
    const record = 4 + i * 8, at = data.readUInt32BE(record + 4);
    if (u16(at) !== 4 || !(u16(record) === 0 || u16(record) === 3)) continue;
    const bytes = u16(at + 6);
    return char => {
      const code = char.codePointAt(0);
      if (code >= 65536) return 0;
      let end = at + 14;
      while (u16(end) < code) end += 2;
      const start = end + bytes + 2, delta = start + bytes, range = delta + bytes;
      if (code < u16(start)) return 0;
      const base = u16(range) ? u16(range + u16(range) + 2 * (code - u16(start))) : code;
      return base ? (base + u16(delta)) & 65535 : 0;
    };
  }
  throw new Error('missing Unicode cmap 4');
}

function kerning(data) {
  const pairs = new Map();
  if (!data) return pairs;
  const apple = data.readUInt16BE(0) === 1;
  equal(apple ? data.readUInt32BE(4) : data.readUInt16BE(2), 1);
  equal(apple ? data[13] : data[8], 0);
  const at = apple ? 16 : 10;
  for (let i = 0; i < data.readUInt16BE(at); i++) {
    const key = at + 8 + 6 * i;
    pairs.set(data.readUInt32BE(key), data.readInt16BE(key + 4));
  }
  return pairs;
}

/** @param {string} path @param {number} [index] @param {number[]} [location] */
export function fontFile(path, index = 0, location = []) {
  const file = readFileSync(path);
  const ttc = file.toString('ascii', 0, 4) === 'ttcf';
  if (!ttc) equal(index, 0);
  const start = ttc ? file.readUInt32BE(12 + index * 4) : 0;
  const tables = new Map();
  for (let i = 0; i < file.readUInt16BE(start + 4); i++) {
    const at = start + 12 + i * 16, offset = file.readUInt32BE(at + 8);
    tables.set(file.toString('ascii', at, at + 4), file.subarray(offset, offset + file.readUInt32BE(at + 12)));
  }
  const lookup = mapping(tables.get('cmap'));
  // Use legacy kerning only when GPOS has no kern feature. Many faces ship both for the same pairs.
  const position = positioning(tables.get('GPOS'), tables.get('GDEF'),
    (data, store) => variationStore(data, store, location));
  const pairs = position ? new Map() : kerning(tables.get('kern'));
  const ids = new Map(), advances = new Map();
  const glyph = char => {
    if (!ids.has(char)) ids.set(char, lookup(char));
    return ids.get(char);
  };
  const last = tables.get('hhea').readUInt16BE(34) - 1, metrics = tables.get('hmtx');
  const delta = location.length ? variation(tables.get('HVAR'), location) : () => 0;
  const advance = id => metrics.readUInt16BE(4 * Math.min(id, last)) + delta(id);
  const has = char => glyph(char) !== 0;
  const width = char => {
    const id = glyph(char);
    ok(id, 'missing ' + char);
    if (!advances.has(id)) advances.set(id, advance(id));
    return advances.get(id);
  };
  const kern = (a, b) => {
    const left = glyph(a), right = glyph(b), key = 65536 * left + right;
    if (position && !pairs.has(key)) pairs.set(key, position(left, right));
    return pairs.get(key) ?? 0;
  };
  return { em: tables.get('head').readUInt16BE(18), zero: advance(glyph('0')), width, kern, has };
}
