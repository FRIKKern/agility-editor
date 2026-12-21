// Horizontal kern feature of the default Latin language system. The reference corpus needs
// PairPos (including extension lookups), not contextual marks, device pixels or GSUB.
import { equal, ok } from 'node:assert/strict';

export function positioning(data, gdef, variation) {
  if (!data) return;
  const u16 = at => data.readUInt16BE(at), u32 = at => data.readUInt32BE(at);
  const tag = at => data.toString('ascii', at, at + 4);
  const list = (at, stride = 2) => Array.from({ length: u16(at) }, (_, i) => at + 2 + i * stride);
  const scripts = u16(4), features = u16(6), lookups = u16(8);
  const records = list(scripts, 6);
  const record = records.find(r => tag(r) === 'latn') ?? records.find(r => tag(r) === 'DFLT');
  if (!record) return;
  const script = scripts + u16(record + 4);
  if (!u16(script)) return;
  const lang = script + u16(script);
  const indices = list(lang + 4).flatMap(at => {
    const feature = features + 2 + u16(at) * 6;
    if (tag(feature) !== 'kern') return [];
    return list(features + u16(feature + 4) + 2).map(u16);
  });
  if (!indices.length) return;

  // Coverage returns a pair-set index or undefined. Missing ClassDef entries belong to class zero.
  function mapping(at, coverage) {
    const map = new Map();
    if (u16(at) === 1) {
      if (coverage) list(at + 2).forEach((p, i) => map.set(u16(p), i));
      else list(at + 4).forEach((p, i) => map.set(u16(at + 2) + i, u16(p)));
    } else {
      equal(u16(at), 2);
      for (const p of list(at + 2, 6)) {
        const start = u16(p);
        for (let id = start; id <= u16(p + 2); id++) map.set(id, u16(p + 4) + (coverage ? id - start : 0));
      }
    }
    return map;
  }

  let delta;
  function value(format) {
    const bytes = mask => 2 * (format & mask).toString(2).replaceAll('0', '').length;
    const advance = bytes(3), device = bytes(63);
    return {
      size: bytes(255),
      read(at, base) {
        const x = format & 4 ? data.readInt16BE(at + advance) : 0;
        const offset = format & 64 ? u16(at + device) : 0;
        if (!offset || u16(base + offset + 4) !== 0x8000) return x;
        ok(gdef && gdef.readUInt32BE(0) >= 0x10003);
        delta ??= variation(gdef, gdef.readUInt32BE(14));
        return x + delta(u16(base + offset), u16(base + offset + 2));
      },
    };
  }

  function pair(at) {
    const covered = mapping(at + u16(at + 2), true);
    const first = value(u16(at + 4)), second = value(u16(at + 6)), size = first.size + second.size;
    const read = (p, base) => first.read(p, base) + second.read(p + first.size, base);
    if (u16(at) === 1) {
      return (a, b) => {
        const index = covered.get(a);
        if (index === undefined) return;
        const set = at + u16(at + 10 + index * 2);
        let lo = 0, hi = u16(set);
        while (lo < hi) {
          const mid = (lo + hi) >>> 1, p = set + 2 + mid * (2 + size);
          if (u16(p) === b) return read(p + 2, set);
          if (u16(p) < b) lo = mid + 1;
          else hi = mid;
        }
      };
    }
    equal(u16(at), 2);
    const left = mapping(at + u16(at + 8), false), right = mapping(at + u16(at + 10), false);
    const columns = u16(at + 14);
    return (a, b) => {
      if (!covered.has(a)) return;
      const index = (left.get(a) ?? 0) * columns + (right.get(b) ?? 0);
      return read(at + 16 + index * size, at);
    };
  }

  const groups = [...new Set(indices)].map(index => {
    const lookup = lookups + u16(lookups + 2 + 2 * index);
    return list(lookup + 4).flatMap(p => {
      let type = u16(lookup), at = lookup + u16(p);
      if (type === 9) {
        equal(u16(at), 1);
        type = u16(at + 2);
        at += u32(at + 4);
      }
      return type === 2 ? [pair(at)] : [];
    });
  });
  return (a, b) => {
    let total = 0;
    // The first matching subtable wins even for a zero adjustment. Separate lookups accumulate.
    for (const group of groups) {
      for (const adjust of group) {
        const x = adjust(a, b);
        if (x === undefined) continue;
        total += x;
        break;
      }
    }
    return total;
  };
}
