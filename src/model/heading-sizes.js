// One size and one line height for each heading level, for the whole page, as the app that shows it says
// (docs/SDK.md). A size is read into its parts and written out again from them, so no character of what an app gives
// gets into a page by itself, and anything that isn't a length is refused in words that hold nothing of it.
// In the editor `vw` is the width of the frame the author sees (../chrome/canvas-fit.js), else the window's.

/** @typedef {{ size?: string, line?: number }} HeadingLook */
/** @typedef {{ h1?: HeadingLook, h2?: HeadingLook, h3?: HeadingLook, h4?: HeadingLook, h5?: HeadingLook,
 *   h6?: HeadingLook }} Headings */
/** `px`: what it comes to on a page `width` px wide, at 16 px text.
 * @typedef {{ css: string, length: boolean, px: (width: number) => number }} Term */

const LEVELS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], KEYS = ['size', 'line'];
const PART = /\s*(?:(\d+(?:\.\d+)?|\.\d+)(px|rem|vw)?(?![\w.%])|(clamp|min|max|calc)\(|([-+*/(),]))/y;
const LONGEST = 200, WIDTHS = [320, 390, 768, 1440, 3840];
const PER = { px: () => 1, rem: () => 16, vw: (/** @type {number} */ width) => width / 100 };
const MATH = {
  calc: (/** @type {number[]} */ [value]) => value,
  min: (/** @type {number[]} */ all) => Math.min(...all),
  max: (/** @type {number[]} */ all) => Math.max(...all),
  clamp: (/** @type {number[]} */ [least, value, most]) => Math.max(least, Math.min(value, most)),
};
const COUNT = { calc: [1, 1], min: [1, 9], max: [1, 9], clamp: [3, 3] };

const SHOULD = {
  headings: 'should be an object with h1, h2, h3, h4, h5 or h6',
  level: 'should be an object with a size, a line or both, and nothing else',
  size: 'should be a length, such as 48px or clamp(2rem, 1rem + 4vw, 6rem). It can have px, rem and vw, and clamp(), '
    + 'min(), max() and calc(), and has to come out between 1 and 1000 px where the page is '
    + `${WIDTHS.slice(0, -1).join(', ')} and ${WIDTHS.at(-1)} px wide`,
  line: 'should be a number from 0.5 to 3, such as 1.1',
};

/** The parts of a size, or null when there is anything else in it. @param {string} text */
function parts(text) {
  const all = [];
  PART.lastIndex = 0;
  for (let at = 0; at < text.length; at = PART.lastIndex) {
    const part = PART.exec(text);
    if (!part) return null;
    all.push({ number: part[1], unit: part[2], call: part[3], sign: part[4] });
  }
  return all;
}

/** A size written for the page, or null when it can't be used. @param {unknown} given */
export function readSize(given) {
  if (typeof given !== 'string' || given.length > LONGEST) return null;
  const all = parts(given.trim());
  if (!all?.length) return null;
  let at = 0;
  const wrong = () => { throw new SyntaxError(); };
  const next = (/** @type {string} */ sign) => all[at]?.sign === sign && !!++at;

  /** @returns {Term} */
  function one() {
    const minus = next('-'), { number, unit, call, sign } = all[at++] ?? wrong();
    if (number) {
      const css = `${minus ? '-' : ''}${number}`, value = Number(css), per = unit ? PER[unit] : () => 1;
      return { css: unit === 'vw' ? `${css} * var(--agility-vw, 1vw)` : css + (unit ?? ''), length: !!unit,
        px: (width) => value * per(width) };
    }
    if (minus || !(call || sign === '(')) return wrong();
    const inner = [sum()];
    while (next(',')) inner.push(sum());
    const [least, most] = COUNT[call ?? 'calc'];
    if (!next(')') || inner.length < least || inner.length > most
      || inner.some(({ length }) => length !== inner[0].length)) return wrong();
    return { css: `${call ?? ''}(${inner.map(({ css }) => css).join(', ')})`, length: inner[0].length,
      px: (width) => MATH[call ?? 'calc'](inner.map(({ px }) => px(width))) };
  }
  /** @returns {Term} */
  function product() {
    let left = one();
    for (;;) {
      const times = next('*');
      if (!times && !next('/')) return left;
      const from = left, by = one();
      if (times ? from.length && by.length : by.length) return wrong();
      left = { css: `${from.css} ${times ? '*' : '/'} ${by.css}`, length: from.length || by.length,
        px: (width) => times ? from.px(width) * by.px(width) : from.px(width) / by.px(width) };
    }
  }
  /** @returns {Term} */
  function sum() {
    let left = product();
    for (;;) {
      const plus = next('+');
      if (!plus && !next('-')) return left;
      const from = left, by = product();
      if (from.length !== by.length) return wrong();
      left = { css: `${from.css} ${plus ? '+' : '-'} ${by.css}`, length: from.length,
        px: (width) => from.px(width) + (plus ? 1 : -1) * by.px(width) };
    }
  }
  try {
    const alone = all[0].sign, size = one();
    if (alone || at !== all.length || !size.length) return null;
    if (!WIDTHS.every((width) => size.px(width) >= 1 && size.px(width) <= 1000)) return null;
    return size.css.includes('(--agility-vw') && !all[0].call ? `calc(${size.css})` : size.css;
  } catch {
    return null;
  }
}

/** The own keys of a plain object and what they hold, read once, or null. No getter runs. @param {unknown} value
 * @param {string[]} known the only keys it may have @returns {Map<string, unknown> | null} */
function entries(value, known) {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const found = new Map();
    for (const key of Reflect.ownKeys(value)) {
      const entry = Reflect.getOwnPropertyDescriptor(value, key);
      if (typeof key !== 'string' || !known.includes(key) || !entry || !('value' in entry)) return null;
      if (entry.value !== undefined) found.set(key, entry.value);
    }
    return found;
  } catch {
    return null;
  }
}

/** `headings` in the options for a finished page. No getter runs, and one gives null, so that it is refused by name
 * rather than left out in silence. @param {any} options */
export function givenHeadings(options) {
  try {
    const entry = Reflect.getOwnPropertyDescriptor(options, 'headings');
    return entry && ('value' in entry ? entry.value : null);
  } catch {
    return undefined;
  }
}

/** What an app gives as `headings`: the sizes as the page writes them, or in plain words why they can't be used.
 * Nothing given is no sizes. @param {unknown} given
 * @returns {{ sizes?: Headings, wrong?: { path: string, message: string } }} */
export function readHeadings(given) {
  if (given === undefined) return {};
  const wrong = (/** @type {string} */ path, /** @type {keyof typeof SHOULD} */ what) =>
    ({ wrong: { path, message: SHOULD[what] } });
  const levels = entries(given, LEVELS);
  if (!levels) return wrong('headings', 'headings');
  /** @type {Headings} */ const sizes = {};
  for (const [level, value] of levels) {
    const look = entries(value, KEYS), path = `headings.${level}`;
    if (!look?.size) return wrong(path, 'level');
    const line = look.get('line'), size = look.has('size') ? readSize(look.get('size')) : undefined;
    if (size === null) return wrong(`${path}.size`, 'size');
    if (look.has('line') && !(typeof line === 'number' && line >= 0.5 && line <= 3))
      return wrong(`${path}.line`, 'line');
    sizes[level] = { ...(size && { size }), ...(look.has('line') && { line }) };
  }
  return { sizes };
}
