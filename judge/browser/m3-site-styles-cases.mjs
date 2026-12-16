// The declarations the M3 site-styles proof (m3-site-styles.test.mjs) sets in Chrome, and the planted faults it must
// catch. Every floor is met exactly at its boundary grey and refused one step past it, in light and in dark
// (the boundaries of judge/lib/site-styles-judge.test.mjs).
import { contrastRatio, SITE_STYLE_FLOORS } from '../../src/model/site-styles.js';

/** @typedef {'light' | 'dark'} Scheme */

const pair = (kind, light, dark) =>
  ({ kind, light: { fg: light[0], bg: light[1] }, dark: { fg: dark[0], bg: dark[1] } });

/** Each kind: its floor, its words in the editor, and the grey that holds on white (light) or black (dark), then the
 * next grey that does not. */
export const FLOORS = [
  { kind: 'normal', min: 7, words: 'Text', light: ['#595959', '#5a5a5a'], dark: ['#959595', '#949494'] },
  { kind: 'large', min: 4.5, words: 'Large text', light: ['#767676', '#777777'], dark: ['#757575', '#747474'] },
  { kind: 'ui', min: 3, words: 'Controls', light: ['#949494', '#959595'], dark: ['#5a5a5a', '#595959'] },
  { kind: 'ring', min: 3, words: 'Focus rings', light: ['#949494', '#959595'], dark: ['#5a5a5a', '#595959'] },
];
export const SCHEMES = /** @type {const} */ (['light', 'dark']);

/** A pair at its floor in both schemes, or stepped under it in `under`. @param {(typeof FLOORS)[number]} f
 * @param {Scheme} [under] */
const floorPair = (f, under) => pair(f.kind, [f.light[under === 'light' ? 1 : 0], '#ffffff'],
  [f.dark[under === 'dark' ? 1 : 0], '#000000']);

/** Every kind exactly at its floor in light and dark, and a second skin of green text. */
export const PASSING = Object.freeze({ skins: [{ pairs: FLOORS.map((f) => floorPair(f)) },
  { pairs: [pair('normal', ['#ffffff', '#14532d'], ['#bbf7d0', '#14532d'])] }] });

/** PASSING with one pair one step under its floor in one scheme: text, large text, controls and focus rings, each in
 * light and in dark. `path` is where the editor and the judge must say it. */
export const FAILING = FLOORS.flatMap((f, index) => SCHEMES.map((scheme) => {
  const siteStyles = structuredClone(PASSING);
  siteStyles.skins[0].pairs[index] = floorPair(f, scheme);
  const colours = siteStyles.skins[0].pairs[index][scheme];
  return { name: `${f.words.toLowerCase()} in ${scheme}`, kind: f.kind, scheme, min: f.min, words: f.words,
    path: `skins[0].pairs[${index}].${scheme}`, ratio: contrastRatio(colours.fg, colours.bg), siteStyles };
}));

/** Declarations that cannot be graded: the editor refuses them and the judge finds them incomplete.
 * @type {[string, unknown][]} */
export const MALFORMED = [
  ['an empty object', {}],
  ['no skins', { skins: [] }],
  ['a skin with no pairs', { skins: [{ pairs: [] }] }],
  ['a kind that is not one', { skins: [{ pairs: [{ ...floorPair(FLOORS[0]), kind: 'body' }] }] }],
  ['a token, not a colour',
    { skins: [{ pairs: [pair('ring', ['var(--ui-ring)', '#ffffff'], ['#ffffff', '#000000'])] }] }],
  ['a colour with alpha', { skins: [{ pairs: [pair('normal', ['#00000080', '#ffffff'], ['#ffffff', '#000000'])] }] }],
  ['no dark pair', { skins: [{ pairs: [{ kind: 'normal', light: { fg: '#000000', bg: '#ffffff' } }] }] }],
  ['a skins list that is a string', { skins: 'all' }],
];

/** A stand-in check that grades as the editor's does, with the faults planted in it. Each plant is one way contrast
 * enforcement breaks. @param {{ floors?: Record<string, number>, schemes?: readonly Scheme[],
 *   ratio?: (r: number) => number }} plant */
function plantedAudit({ floors = SITE_STYLE_FLOORS, schemes = SCHEMES, ratio = (r) => r }) {
  return (/** @type {any} */ site) => {
    const findings = [];
    site.skins.forEach((skin, s) => skin.pairs.forEach((p, i) => {
      for (const scheme of schemes) {
        const r = ratio(contrastRatio(p[scheme].fg, p[scheme].bg));
        if (r < floors[p.kind]) findings.push({ code: 'contrast', path: `skins[${s}].pairs[${i}].${scheme}` });
      }
    }));
    return { ok: findings.length === 0, findings };
  };
}

/** Broken editor checks: each lets at least one failing pair through, or refuses the passing declaration. */
export const PLANTED_AUDITS = {
  'ratios rounded to two places before the floor': plantedAudit({ ratio: (r) => Math.round(r * 100) / 100 }),
  'light graded only': plantedAudit({ schemes: ['light'] }),
  'dark graded only': plantedAudit({ schemes: ['dark'] }),
  'every kind held to 3:1': plantedAudit({ floors: { normal: 3, large: 3, ui: 3, ring: 3 } }),
  'large text held to the text floor': plantedAudit({ floors: { ...SITE_STYLE_FLOORS, large: 7 } }),
  'focus rings not held': plantedAudit({ floors: { ...SITE_STYLE_FLOORS, ring: 0 } }),
};

/** Broken forwarding to the judge, applied to the snapshot Chrome measured: each hides a failing pair from it. */
export const PLANTED_FORWARDS = {
  'site styles not forwarded': ({ site_styles: _dropped, ...snapshot }) => snapshot,
  'light forwarded for dark': (snapshot) => scheme(snapshot, (p) => ({ ...p, dark: p.light })),
  'dark forwarded for light': (snapshot) => scheme(snapshot, (p) => ({ ...p, light: p.dark })),
  'every pair forwarded as a control': (snapshot) => scheme(snapshot, (p) => ({ ...p, kind: 'ui' })),
};

/** The snapshot with every forwarded pair changed by `change`. */
function scheme(snapshot, change) {
  const site_styles = structuredClone(snapshot.site_styles);
  for (const skin of site_styles.skins) skin.pairs = skin.pairs.map(change);
  return { ...snapshot, site_styles };
}
