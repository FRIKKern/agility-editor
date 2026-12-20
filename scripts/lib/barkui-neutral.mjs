// Read the pinned neutral skin once per export. Refuse an unknown alias, alpha or non-neutral colour.
// Both starter documents and standalone mail use these sRGB channels without a runtime dependency on BarkUI.
import { readFileSync } from 'node:fs';

const pinned = () => readFileSync(new URL('../../node_modules/@barkpark/barkui/tokens.css', import.meta.url), 'utf8');

// Use the pinned light Ember surface without switching the skin of the controls or the dark page.
export function lightPaperHsl(css = pinned()) {
  const ember = css.match(/\[data-skin="ember"\][^{]*\{([^}]*)\}/)?.[1];
  const light = ember?.match(/--bark-base-background:\s*light-dark\((hsl\([\d.]+ [\d.]+% [\d.]+%\)),/)?.[1];
  if (!light) throw new Error('Missing the light Ember background in BarkUI tokens');
  return light;
}

export function paperToken(css) {
  return `--agility-paper-light: ${lightPaperHsl(css)};`;
}

// Opaque HSL from tokens.css to sRGB channels in the range 0–1.
export function hslChannels(value) {
  const hsl = value.match(/^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%\)$/);
  if (!hsl) throw new Error('Expected an opaque HSL token, received ' + value);
  const [h, s, l] = [Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100];
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

export function neutralChannel() {
  const css = pinned();
  const tokens = new Map();
  for (const [, selectors, block] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some(s => s.trim() === ':root' || s.trim().endsWith('[data-skin="neutral"]'))) continue;
    for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens.set(name, value);
  }
  return (name, scheme) => {
    const alias = tokens.get(name)?.match(/^var\((--[\w-]+)\)$/)?.[1];
    const pair = tokens.get(alias ?? name)?.match(/^light-dark\(hsl\(0 0% ([\d.]+)%\), hsl\(0 0% ([\d.]+)%\)\)$/);
    if (!pair) throw new Error('Expected a neutral light and dark pair for ' + name);
    return Math.round(Number(pair[scheme === 'light' ? 1 : 2]) / 100 * 255);
  };
}
