// Apple Mail's dark mode, as mail-compat.js checks it: both schemes declared, and every dark paint a root token
// (--bark-*, --ui-*) with a concrete value in each scheme.

/** @typedef {import('./mail-compat.js').Part} Part */
/** @typedef {import('./mail-compat.js').Rule} Rule */

const THEME_TOKEN = /^--(?:bark|ui)-[\w-]+$/;
const PAINT = /^(?:background|(?:[a-z-]+-)?color|fill|stroke)$/;
const tokenRef = (value) => /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
const pair = (paints) => paints.some(([name]) => name === 'color') &&
  paints.some(([name]) => name === 'background-color' || name === 'background');
const SWATCH = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch))\([\d.,%+\s/-]+\))$/i;

/** @param {Part[]} head @param {Rule[] | undefined} rules */
export function safeDarkMode(head, rules) {
  const schemes = head.filter(({ tag, attrs }) =>
    tag === 'meta' && attrs.get('name')?.toLowerCase() === 'color-scheme');
  const scheme = schemes[0]?.attrs.get('content')?.trim() ?? '';
  if (schemes.length !== 1 || !/^(?:light\s+dark|dark\s+light)$/i.test(scheme) || !rules) return false;
  const base = new Map();
  const overrides = new Map();
  for (const { selector, mode, styles } of rules) {
    if (selector !== ':root' || mode === 'other') continue;
    const target = mode === 'dark' ? overrides : base;
    for (const [name, value] of styles) if (THEME_TOKEN.test(name)) target.set(name, value);
  }
  const tokens = new Map([...base, ...overrides]);
  let paired = false;
  for (const { mode, styles } of rules) {
    if (mode !== 'dark') continue;
    const paints = styles.filter(([name]) => PAINT.test(name));
    if (paints.some(([, value]) => !SWATCH.test(tokens.get(tokenRef(value))))) return false;
    paired ||= pair(paints);
  }
  return paired || rules.some(({ mode, styles }) => {
    if (mode !== 'base') return false;
    const paints = styles.filter(([name]) => PAINT.test(name));
    return pair(paints) && paints.every(([, value]) => {
      const name = tokenRef(value);
      return SWATCH.test(base.get(name)) && SWATCH.test(overrides.get(name));
    });
  });
}
