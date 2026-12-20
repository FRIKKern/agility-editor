// Resolve the pinned BarkUI token pairs in Node. Assumes opaque HSL and the skin selectors in tokens.css.
// Component overrides and actual browser paint belong to the browser suite.
import { ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const TOKENS = readFileSync(new URL('../node_modules/@barkpark/barkui/tokens.css', import.meta.url), 'utf8');
export const SKINS = [...new Set([...TOKENS.matchAll(/\[data-skin="([\w-]+)"\]/g)].map((m) => m[1]))];

/** The declarations of every tokens.css rule whose selector list names `selector`, in source order. */
const declarations = (selector) => [...TOKENS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter(([, sel]) => sel.split(',').map((s) => s.trim()).includes(selector))
  .flatMap(([, , body]) => [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));

/** Splits `a, b` at its top-level comma. */
function pair(args) {
  let depth = 0;
  for (let i = 0; i < args.length; i++) {
    depth += args[i] === '(' ? 1 : args[i] === ')' ? -1 : 0;
    if (args[i] === ',' && depth === 0) return [args.slice(0, i).trim(), args.slice(i + 1).trim()];
  }
  throw new Error(`no pair in ${args}`);
}

/** A token's sRGB channels (0–1) in `skin` and `scheme`. */
export function colour(name, skin, scheme) {
  const vars = new Map([...declarations(':root'), ...declarations(`[data-skin="${skin}"]`),
    ...declarations('[data-skin]')]);
  let value = `var(${name})`;
  for (let guard = 0; guard < 20; guard++) {
    const v = value.match(/^var\((--[\w-]+)\)$/);
    const ld = value.match(/^light-dark\((.*)\)$/);
    if (v) value = vars.get(v[1]) ?? '';
    else if (ld) value = pair(ld[1])[scheme === 'light' ? 0 : 1];
    else break;
  }
  const hsl = value.match(/^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%\)$/);
  ok(hsl, `${skin} ${scheme} ${name}: an opaque hsl(), not ${value}`);
  const [h, s, l] = [Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100];
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
