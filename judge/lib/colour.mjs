// The judge's colour reading: hex colours only, graded by the WCAG 2 contrast ratio. judge.mjs and site-styles.mjs
// both read colours through here, so neither imports the other.
const channel = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
// Only #rgb and #rrggbb are read; anything else is not a colour the judge can grade (law incomplete).
export function hexColour(value) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? ''));
  if (!m) return null;
  return m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
}
const luminance = (hex) => {
  const n = parseInt(hexColour(hex), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
// WCAG 2 contrast ratio of two #rrggbb colours.
export function contrastRatio(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}
