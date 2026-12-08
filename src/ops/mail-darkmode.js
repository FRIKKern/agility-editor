import { TIER1_SURFACES } from '../model/surface-id.js';

/** @typedef {import('../model/types.js').Finding & {
 *   blockId?: string, profile?: string, ratio?: number, minimum?: number
 * }} Finding */
/** @typedef {{ foregroundLuminance: number, surfaceLuminance: number }} LuminancePair */
/** @typedef {LuminancePair & { foreground: string, surface: string }} TokenPair */

const EMAIL = TIER1_SURFACES.email;
const ACCESSOR = Symbol('accessor');
const TOKEN = /^--(?:bark|ui)-[a-z][a-z0-9-]*(?![\s\S])/;
const MINIMUM = new Map([['text', 4.5], ['large-text', 3], ['cta', 4.5], ['badge', 4.5], ['image', 3]]);
const INVERSIONS = Object.freeze({
  'outlook-web': 'partial', 'outlook-mso': 'full', 'gmail-ios': 'full', 'gmail-android': 'partial',
});
const SCHEME = 'light dark';
const HEAD = `<meta name="color-scheme" content="${SCHEME}">` +
  `<meta name="supported-color-schemes" content="${SCHEME}">`;
const ROOT_RULE = Object.freeze({ selector: ':root',
  declarations: Object.freeze({ 'color-scheme': SCHEME, 'supported-color-schemes': SCHEME }) });

/** @param {unknown} value @param {boolean} [array] @returns {value is object} */
function hasPlainPrototype(value, array = false) {
  if (value === null || typeof value !== 'object') return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return array ? Array.isArray(value) && prototype === Array.prototype :
      !Array.isArray(value) && (prototype === Object.prototype || prototype === null);
  } catch {
    return false;
  }
}

/** @param {object} value @param {string | number} name @returns {unknown} */
function own(value, name) {
  try {
    const slot = Object.getOwnPropertyDescriptor(value, name);
    if (!slot || Object.hasOwn(slot, 'value')) return slot?.value;
  } catch {
    return ACCESSOR;
  }
  return ACCESSOR;
}

/** @param {unknown} value @returns {value is number} */
const luminance = (value) => typeof value === 'number' && value >= 0 && value <= 1;
/** @param {unknown} value @returns {value is string} */
const tokenName = (value) => typeof value === 'string' && TOKEN.test(value);

/** @param {unknown} value */
function blockCount(value) {
  if (!hasPlainPrototype(value, true)) return 0;
  const length = own(value, 'length');
  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 1) return 0;
  try {
    return Object.getOwnPropertyNames(value).length === length + 1 ? length : 0;
  } catch {
    return 0;
  }
}

/** @param {unknown} value @returns {LuminancePair | undefined} */
function readLuminance(value) {
  if (!hasPlainPrototype(value)) return;
  const foregroundLuminance = own(value, 'foregroundLuminance');
  const surfaceLuminance = own(value, 'surfaceLuminance');
  if (luminance(foregroundLuminance) && luminance(surfaceLuminance)) return { foregroundLuminance, surfaceLuminance };
}

/** @param {unknown} value @returns {TokenPair | undefined} */
function readTokens(value) {
  if (!hasPlainPrototype(value)) return;
  const foreground = own(value, 'foreground');
  const surface = own(value, 'surface');
  const pair = readLuminance(value);
  if (tokenName(foreground) && tokenName(surface) && pair) return { foreground, surface, ...pair };
}

/** @param {Finding[]} findings @param {unknown} value @param {string} path @param {Set<string>} ids */
function readBlock(findings, value, path, ids) {
  const invalid = (field, message) => findings.push({ code: 'mail-darkmode-spec', path: `${path}${field}`, message });
  if (!hasPlainPrototype(value)) return void invalid('', 'Use a plain block record');
  const id = own(value, 'id');
  if (typeof id !== 'string' || !id.trim() || id.includes('\0') || ids.has(id))
    return void invalid('.id', 'Supply a unique, nonempty email block ID');
  ids.add(id);
  const kind = own(value, 'kind');
  const minimum = typeof kind === 'string' ? MINIMUM.get(kind) : undefined;
  if (minimum === undefined) return void invalid('.kind', 'Use text, large-text, cta, badge, or image');
  const blends = own(value, 'blendsInDark');
  const png = own(value, 'darkOnTransparentPng');
  if (blends !== undefined && (typeof blends !== 'boolean' || (kind !== 'cta' && kind !== 'badge')))
    return void invalid('.blendsInDark', 'Use a boolean on a CTA or badge');
  if (png !== undefined && (typeof png !== 'boolean' || kind !== 'image'))
    return void invalid('.darkOnTransparentPng', 'Use a boolean on an image');
  const light = readTokens(own(value, 'light'));
  const dark = readTokens(own(value, 'dark'));
  const message = 'Supply both BarkUI token names and their relative luminance values from 0 to 1';
  if (!light) invalid('.light', message);
  if (!dark) invalid('.dark', message);
  const inverted = own(value, 'inverted');
  const samples = hasPlainPrototype(inverted) ? inverted : undefined;
  const invalidSamples = inverted !== undefined && !samples;
  if (invalidSamples) invalid('.inverted', 'Use a plain client sample record');
  if (light && dark) return { id, kind, path, minimum, light, dark, inverted: samples, invalidSamples,
    blended: blends === true, transparent: png === true };
}

/** @param {unknown} input @param {Finding[]} findings */
function readSpec(input, findings) {
  const invalid = (path, message) => findings.push({ code: 'mail-darkmode-spec', path, message });
  if (!hasPlainPrototype(input)) {
    invalid('spec', 'Use a plain email dark-mode specification');
    return [];
  }
  const surface = own(input, 'surface');
  if (surface !== undefined && surface !== EMAIL.id && surface !== EMAIL.legacyId)
    invalid('surface', 'Use the email surface');
  const blocks = own(input, 'blocks');
  const length = blockCount(blocks);
  if (!length) {
    invalid('blocks', 'Supply a nonempty, dense array of block specifications');
    return [];
  }
  const result = [];
  const ids = new Set();
  for (let index = 0; index < length; index++) {
    const block = readBlock(findings, own(/** @type {object} */ (blocks), index), `blocks[${index}]`, ids);
    if (block) result.push(block);
  }
  return result;
}

/** @param {Finding[]} findings */
const report = (findings) => Object.freeze({ ok: !findings.length, surface: EMAIL.id,
  findings: Object.freeze(findings.map((finding) => Object.freeze(finding))) });

/** @param {TokenPair} pair */
const paint = (pair) => Object.freeze({ color: `var(${pair.foreground})`, 'background-color': `var(${pair.surface})` });
/** @param {string} id */
const cssId = (id) => id.replace(/[^a-zA-Z0-9_-]/gu, (char) => `\\${char.codePointAt(0).toString(16)} `);

/** Plan additive head markup and paint rules for { surface?, blocks: [{ id, kind, light, dark }] }.
 * Each pair supplies foreground and surface BarkUI token names plus their relative luminance values.
 * Serialize rootRule and the supported client overrides into the delivery stylesheet after resolving their tokens.
 * Inline the base pair and assign the MSO class on each target. Keep Gmail's inline pair and the live content.
 * @param {unknown} input
 */
export function planMailDarkMode(input) {
  const findings = [];
  const specs = readSpec(input, findings);
  const result = report(findings);
  if (!result.ok) return Object.freeze({ ...result, plan: null });
  const apple = [];
  const outlook = [];
  const mso = [];
  const blocks = specs.map(({ id, kind, light, dark, blended, transparent }, index) => {
    const row = `[data-block-id="${cssId(id)}"]`;
    const target = kind === 'cta' ? ' a' : '';
    const selector = row + target;
    const msoClass = `mail-mode-${index + 1}`;
    const inline = paint(light);
    const override = paint(dark);
    const scoped = ['[data-ogsc]', '[data-ogsb]'].flatMap((hook) => [
      `${hook} ${selector}`, `${row}${hook}${target}`, ...(target ? [`${selector}${hook}`] : []),
    ]);
    apple.push(Object.freeze({ selector, paint: override }));
    outlook.push(Object.freeze({ selector: scoped.join(', '), paint: override }));
    mso.push(Object.freeze({ selector: `.${msoClass}`, paint: inline }));
    return Object.freeze({ id, selector, msoClass, inline, contrastOutline: blended, opaqueBacking: transparent });
  });
  const clients = Object.freeze({
    'apple-mail': Object.freeze({ media: '(prefers-color-scheme: dark)', important: true,
      rules: Object.freeze(apple) }),
    'outlook-web': Object.freeze({ inversion: INVERSIONS['outlook-web'], important: true,
      rules: Object.freeze(outlook) }),
    'outlook-mso': Object.freeze({
      inversion: INVERSIONS['outlook-mso'], open: '<!--[if mso]>', close: '<![endif]-->', rules: Object.freeze(mso),
    }),
    'gmail-ios': Object.freeze({ inversion: INVERSIONS['gmail-ios'], strategy: 'keep-inline-pair-invertible' }),
    'gmail-android': Object.freeze({ inversion: INVERSIONS['gmail-android'], strategy: 'check-selective-inversion' }),
  });
  const plan = Object.freeze({ headHtml: HEAD, rootRule: ROOT_RULE, blocks: Object.freeze(blocks), clients });
  return Object.freeze({ ...result, plan });
}

/** Normalize the WCAG formula by scaling both luminances and the offset by 20. @param {LuminancePair} pair */
function contrast({ foregroundLuminance: ink, surfaceLuminance: surface }) {
  return (20 * Math.max(ink, surface) + 1) / (20 * Math.min(ink, surface) + 1);
}

/** Audit the authored pairs and effective client inversion samples. Use kind 'image' for essential artwork.
 * Supply block.inverted[client] with the measured foreground and surface luminances after client recoloring.
 * Set blendsInDark for a CTA or badge that loses its boundary, and darkOnTransparentPng for affected artwork.
 * @param {unknown} input
 */
export function auditMailContrast(input) {
  const findings = [];
  for (const block of readSpec(input, findings)) {
    const { path, id, minimum, light, dark, inverted } = block;
    /** @param {LuminancePair} pair @param {string} field @param {string} profile @param {TokenPair} [tokens] */
    const check = (pair, field, profile, tokens) => {
      const ratio = contrast(pair);
      const target = tokens ? `${tokens.foreground} or ${tokens.surface}` : `the rendered pair in ${profile}`;
      if (ratio < minimum) findings.push({ code: 'mail-contrast', path: `${path}.${field}`, blockId: id,
        profile, ratio, minimum, message: `Adjust ${target} to reach ${minimum}:1` });
    };
    check(light, 'light', 'light', light);
    check(dark, 'dark', 'dark', dark);
    for (const [client, inversion] of block.invalidSamples ? [] : Object.entries(INVERSIONS)) {
      const field = `${path}.inverted.${client}`;
      const pair = inverted && readLuminance(own(inverted, client));
      if (pair) check(pair, `inverted.${client}`, client);
      else findings.push({ code: 'mail-inversion-sample', path: field, blockId: id, profile: client,
        message: `Supply the effective luminance pair after ${inversion} inversion in ${client}` });
    }
    if (block.blended) findings.push({ code: 'mail-dark-blend', path: `${path}.blendsInDark`, blockId: id,
      message: 'Use a contrasting outline or a distinct fill so the CTA or badge remains visible' });
    if (block.transparent) findings.push({
      code: 'mail-dark-png', path: `${path}.darkOnTransparentPng`, blockId: id,
      message: 'Give the PNG an opaque backing or use artwork that stays legible after inversion',
    });
  }
  return report(findings);
}
