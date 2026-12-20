// Read the pinned neutral skin once per export. Refuse an unknown alias, alpha or non-neutral colour.
// Both starter documents and standalone mail use these sRGB channels without a runtime dependency on BarkUI.
import { readFileSync } from 'node:fs';

const pinned = () => readFileSync(new URL('../../node_modules/@barkpark/barkui/tokens.css', import.meta.url), 'utf8');

// Use the pinned light Ember surface without switching the skin of the controls or the dark page.
export function paperToken(css = pinned()) {
  const ember = css.match(/\[data-skin="ember"\][^{]*\{([^}]*)\}/)?.[1];
  const light = ember?.match(/--bark-base-background:\s*light-dark\((hsl\([\d.]+ [\d.]+% [\d.]+%\)),/)?.[1];
  if (!light) throw new Error('Missing the light Ember background in BarkUI tokens');
  return `--agility-paper-light: ${light};`;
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
