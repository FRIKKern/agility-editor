// Independent, unhinted, left-to-right ASCII model. Greedy word wrapping ignores trailing collapsible spaces,
// then takes the upper median excluding the last line. Also check every 81-character substring independently.
// Browser tests own actual line breaking, ligatures, optical interpolation, fallback, Unicode and available space.
import { ok } from 'node:assert/strict';

/** @param {ReturnType<import('./type-font.mjs').fontFile>} font
 * @param {string} text @param {boolean} eyebrow */
export function reference(font, text, eyebrow) {
  ok(/^[!-~]+(?: [!-~]+)+$/.test(text) && text.length >= 81, 'expected long ASCII prose');
  const painted = eyebrow ? text.toUpperCase() : text;
  const advances = Array.from(painted, c => font.width(c) + (eyebrow ? 0.08 * font.em : 0));
  const kern = Array.from(painted, (c, i) => i ? font.kern(painted[i - 1], c) : 0);
  function span(start, end) {
    let width = advances[start];
    for (let i = start + 1; i < end; i++) width += advances[i] + kern[i];
    return width;
  }
  let smallest = Infinity;
  for (let i = 0; i <= text.length - 81; i++) smallest = Math.min(smallest, span(i, i + 81));
  const ends = [...painted.matchAll(/ |$/g)].map(match => match.index);
  const starts = [0, ...ends.slice(0, -1).map(n => n + 1)];
  // Even a different word-wrap strategy cannot produce a longer whole-word line than this.
  const spans = starts.flatMap(start => ends.filter(end => end - start >= 60)
    .map(end => span(start, end)));
  const shortest60 = Math.min(...spans);
  return (ch) => {
    const cap = ch * font.zero + (eyebrow ? 5 * font.em : 0);
    ok(Number.isFinite(cap) && cap > 0);
    const lines = [];
    let start = 0, last = 0;
    for (const end of ends) {
      if (span(start, end) > cap) {
        ok(last > start, 'word exceeds the reference column');
        lines.push(last - start);
        start = last + 1;
      }
      last = end;
    }
    lines.push(painted.length - start);
    const full = lines.slice(0, -1).sort((a, b) => a - b);
    return { typical: full[Math.floor(full.length / 2)], max: Math.max(...lines), lines, cap, smallest, shortest60 };
  };
}

export function readable({ typical, max, cap, smallest }) {
  return typical >= 60 && typical <= 75 && max <= 80 && cap < smallest;
}
