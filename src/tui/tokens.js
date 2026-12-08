import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/** Convert one opaque CSS HSL value to packed 8-bit sRGB. */
function hslToRgb24(/** @type {number} */ hue, /** @type {number} */ saturation, /** @type {number} */ lightness) {
  const l = lightness / 100;
  const amplitude = saturation / 100 * Math.min(l, 1 - l);
  const hueStep = ((hue % 360 + 360) % 360) / 30;
  const channel = (/** @type {number} */ offset) => {
    const phase = (offset + hueStep) % 12;
    return Math.round(255 * (l - amplitude * Math.max(-1, Math.min(phase - 3, 9 - phase, 1))));
  };
  return (channel(0) << 16) | (channel(8) << 8) | channel(4);
}

const path = createRequire(import.meta.url).resolve('@barkpark/barkui/tokens.css');
const css = readFileSync(path, 'utf8');
const neutral = css.match(/\[data-skin="neutral"\]\s*\{([^{}]*)\}/)?.[1];
if (neutral === undefined) throw new Error('BarkUI tokens.css is missing the neutral skin');

const num = String.raw`([+-]?(?:\d*\.)?\d+)`;
const opaqueHsl = String.raw`hsl\(\s*${num}\s+${num}%\s+${num}%\s*\)`;
const pair = new RegExp(String.raw`(--bark-[\w-]+)\s*:\s*light-dark\(\s*${opaqueHsl}\s*,\s*${opaqueHsl}\s*\)\s*;`, 'g');
const tokens = new Map(Array.from(neutral.matchAll(pair), ([, name, ...channels]) => {
  const [lh, ls, ll, dh, ds, dl] = channels.map(Number);
  return [name, [hslToRgb24(lh, ls, ll), hslToRgb24(dh, ds, dl)]];
}));

/** @param {string} token @param {'light' | 'dark'} scheme */
export function terminalToken(token, scheme) {
  const values = tokens.get(token);
  if (!values) throw new Error(`BarkUI neutral token ${token} must supply an opaque HSL pair`);
  return values[scheme === 'light' ? 0 : 1];
}
