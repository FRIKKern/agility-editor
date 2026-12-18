import { TIER1_SURFACES } from '../model/surface-id.js';
import { listOf, put, reader, recordOf } from './mail-darkmode-read.js';

/** @typedef {import('./mail-darkmode-read.js').Reader} Reader */
/** @typedef {import('../model/types.js').Finding & {
 *   blockId?: string, profile?: string, ratio?: number, minimum?: number
 * }} Finding */
/** @typedef {{ foregroundLuminance: number, surfaceLuminance: number }} LuminancePair */
/** @typedef {LuminancePair & { foreground: string, surface: string }} TokenPair */

const EMAIL_ID = TIER1_SURFACES.email.id, EMAIL_LEGACY_ID = TIER1_SURFACES.email.legacyId;
const apply = Reflect.apply, hasOwn = Object.hasOwn, freeze = Object.freeze, max = Math.max, min = Math.min;
const exec = RegExp.prototype.exec, trim = String.prototype.trim, find = String.prototype.indexOf;
const codePointAt = String.prototype.codePointAt, slice = String.prototype.slice, hex = Number.prototype.toString;
const TOKEN = /^--(?:bark|ui)-[a-z][a-z0-9-]*(?![\s\S])/;
const MINIMUM = { __proto__: null, text: 4.5, 'large-text': 3, cta: 4.5, badge: 4.5, image: 3 };
const INVERSIONS = freeze({ __proto__: null,
  'outlook-web': 'partial', 'outlook-mso': 'full', 'gmail-ios': 'full', 'gmail-android': 'partial',
});
const CLIENTS = freeze(['outlook-web', 'outlook-mso', 'gmail-ios', 'gmail-android']);
const SCHEME = 'light dark';
const HEAD = `<meta name="color-scheme" content="${SCHEME}">` +
  `<meta name="supported-color-schemes" content="${SCHEME}">`;
const ROOT_RULE = freeze({ selector: ':root',
  declarations: freeze({ 'color-scheme': SCHEME, 'supported-color-schemes': SCHEME }) });

/** @param {unknown} value @returns {value is number} */
const luminance = (value) => typeof value === 'number' && value >= 0 && value <= 1;
/** @param {unknown} value @returns {value is string} */
const tokenName = (value) => typeof value === 'string' && apply(exec, TOKEN, [value]) !== null;
/** Appends a finding by definition. @param {Finding[]} findings @param {Finding} finding */
const add = (findings, finding) => put(findings, findings.length, finding);

/** @param {Reader} read @param {unknown} value @returns {LuminancePair | undefined} */
function readLuminance(read, value) {
  const data = recordOf(read, value);
  if (!data) return;
  const foregroundLuminance = data.foregroundLuminance, surfaceLuminance = data.surfaceLuminance;
  if (luminance(foregroundLuminance) && luminance(surfaceLuminance)) return { foregroundLuminance, surfaceLuminance };
}

/** @param {Reader} read @param {unknown} value @returns {TokenPair | undefined} */
function readTokens(read, value) {
  const data = recordOf(read, value);
  if (!data) return;
  const foreground = data.foreground, surface = data.surface, pair = readLuminance(read, value);
  if (tokenName(foreground) && tokenName(surface) && pair) return { foreground, surface,
    foregroundLuminance: pair.foregroundLuminance, surfaceLuminance: pair.surfaceLuminance };
}

/** @param {Reader} read @param {Finding[]} findings @param {unknown} value @param {string} path
 * @param {Record<string, boolean>} ids */
function readBlock(read, findings, value, path, ids) {
  /** @param {string} field @param {string} message */
  const invalid = (field, message) => add(findings, { code: 'mail-darkmode-spec', path: `${path}${field}`, message });
  const data = recordOf(read, value);
  if (!data) return void invalid('', 'Use a plain block record');
  const id = data.id;
  if (typeof id !== 'string' || !apply(trim, id, []) || apply(find, id, ['\0']) >= 0 ||
    apply(hasOwn, undefined, [ids, id]))
    return void invalid('.id', 'Supply a unique, nonempty email block ID');
  put(ids, id, true);
  const kind = data.kind;
  const minimum = typeof kind === 'string' && apply(hasOwn, undefined, [MINIMUM, kind]) ? MINIMUM[kind] : undefined;
  if (minimum === undefined) return void invalid('.kind', 'Use text, large-text, cta, badge, or image');
  const blends = data.blendsInDark, png = data.darkOnTransparentPng;
  if (blends !== undefined && (typeof blends !== 'boolean' || (kind !== 'cta' && kind !== 'badge')))
    return void invalid('.blendsInDark', 'Use a boolean on a CTA or badge');
  if (png !== undefined && (typeof png !== 'boolean' || kind !== 'image'))
    return void invalid('.darkOnTransparentPng', 'Use a boolean on an image');
  const light = readTokens(read, data.light), dark = readTokens(read, data.dark);
  const message = 'Supply both BarkUI token names and their relative luminance values from 0 to 1';
  if (!light) invalid('.light', message);
  if (!dark) invalid('.dark', message);
  const inverted = data.inverted;
  const samples = recordOf(read, inverted) ?? undefined;
  const invalidSamples = inverted !== undefined && !samples;
  if (invalidSamples) invalid('.inverted', 'Use a plain client sample record');
  if (light && dark) return { __proto__: null, id, kind, path, minimum, light, dark, inverted: samples,
    invalidSamples, blended: blends === true, transparent: png === true };
}

/** @param {Reader} read @param {unknown} input @param {Finding[]} findings */
function readSpec(read, input, findings) {
  /** @param {string} path @param {string} message */
  const invalid = (path, message) => add(findings, { code: 'mail-darkmode-spec', path, message });
  const data = recordOf(read, input);
  /** @type {NonNullable<ReturnType<typeof readBlock>>[]} */ const result = [];
  if (!data) {
    invalid('spec', 'Use a plain email dark-mode specification');
    return result;
  }
  const surface = data.surface;
  if (surface !== undefined && surface !== EMAIL_ID && surface !== EMAIL_LEGACY_ID)
    invalid('surface', 'Use the email surface');
  const blocks = listOf(read, data.blocks);
  const length = blocks ? /** @type {number} */ (blocks.length) : 0;
  if (!length) {
    invalid('blocks', 'Supply a nonempty, dense array of block specifications');
    return result;
  }
  /** @type {Record<string, boolean>} */ const ids = { __proto__: null };
  for (let index = 0; index < length; index++) {
    const block = readBlock(read, findings, blocks[index], `blocks[${index}]`, ids);
    if (block) put(result, result.length, block);
  }
  return result;
}

/** @param {Finding[]} findings */
function report(findings) {
  /** @type {Finding[]} */ const frozen = [];
  for (let i = 0; i < findings.length; i++) put(frozen, i, freeze(findings[i]));
  return freeze({ ok: !findings.length, surface: EMAIL_ID, findings: freeze(frozen) });
}

/** @param {TokenPair} pair */
const paint = (pair) => freeze({ color: `var(${pair.foreground})`, 'background-color': `var(${pair.surface})` });
/** The id with each character outside `[a-zA-Z0-9_-]` as a CSS escape. @param {string} id */
function cssId(id) {
  let out = '';
  for (let i = 0; i < id.length;) {
    const code = /** @type {number} */ (apply(codePointAt, id, [i])), size = code > 0xffff ? 2 : 1;
    const safe = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
      code === 95 || code === 45;
    out += safe ? apply(slice, id, [i, i + 1]) : `\\${apply(hex, code, [16])} `;
    i += size;
  }
  return out;
}

/** Plan additive head markup and paint rules for { surface?, blocks: [{ id, kind, light, dark }] }.
 * Each pair supplies foreground and surface BarkUI token names plus their relative luminance values.
 * Serialize rootRule and the supported client overrides into the delivery stylesheet after resolving their tokens.
 * Inline the base pair and assign the MSO class on each target. Keep Gmail's inline pair and the live content.
 * @param {unknown} input
 */
export function planMailDarkMode(input) {
  /** @type {Finding[]} */ const findings = [];
  const specs = readSpec(reader(), input, findings);
  const result = report(findings);
  if (!result.ok) return freeze({ ok: result.ok, surface: result.surface, findings: result.findings, plan: null });
  /** @type {object[]} */ const apple = [], outlook = [], mso = [], blocks = [];
  for (let index = 0; index < specs.length; index++) {
    const spec = specs[index], id = spec.id;
    const row = `[data-block-id="${cssId(id)}"]`;
    const target = spec.kind === 'cta' ? ' a' : '';
    const selector = row + target;
    const msoClass = `mail-mode-${index + 1}`;
    const inline = paint(spec.light);
    const override = paint(spec.dark);
    /** @param {string} hook */
    const hooked = (hook) => `${hook} ${selector}, ${row}${hook}${target}${target ? `, ${selector}${hook}` : ''}`;
    const scoped = `${hooked('[data-ogsc]')}, ${hooked('[data-ogsb]')}`;
    put(apple, index, freeze({ selector, paint: override }));
    put(outlook, index, freeze({ selector: scoped, paint: override }));
    put(mso, index, freeze({ selector: `.${msoClass}`, paint: inline }));
    put(blocks, index, freeze({ id, selector, msoClass, inline, contrastOutline: spec.blended,
      opaqueBacking: spec.transparent }));
  }
  const clients = freeze({
    'apple-mail': freeze({ media: '(prefers-color-scheme: dark)', important: true, rules: freeze(apple) }),
    'outlook-web': freeze({ inversion: INVERSIONS['outlook-web'], important: true, rules: freeze(outlook) }),
    'outlook-mso': freeze({
      inversion: INVERSIONS['outlook-mso'], open: '<!--[if mso]>', close: '<![endif]-->', rules: freeze(mso),
    }),
    'gmail-ios': freeze({ inversion: INVERSIONS['gmail-ios'], strategy: 'keep-inline-pair-invertible' }),
    'gmail-android': freeze({ inversion: INVERSIONS['gmail-android'], strategy: 'check-selective-inversion' }),
  });
  const plan = freeze({ headHtml: HEAD, rootRule: ROOT_RULE, blocks: freeze(blocks), clients });
  return freeze({ ok: result.ok, surface: result.surface, findings: result.findings, plan });
}

/** Normalize the WCAG formula by scaling both luminances and the offset by 20. @param {LuminancePair} pair */
function contrast(pair) {
  const ink = pair.foregroundLuminance, surface = pair.surfaceLuminance;
  return (20 * max(ink, surface) + 1) / (20 * min(ink, surface) + 1);
}

/** Audit the authored pairs and effective client inversion samples. Use kind 'image' for essential artwork.
 * Supply block.inverted[client] with the measured foreground and surface luminances after client recoloring.
 * Set blendsInDark for a CTA or badge that loses its boundary, and darkOnTransparentPng for affected artwork.
 * @param {unknown} input
 */
export function auditMailContrast(input) {
  /** @type {Finding[]} */ const findings = [];
  const read = reader(), specs = readSpec(read, input, findings);
  for (let b = 0; b < specs.length; b++) {
    const block = specs[b], path = block.path, id = block.id, minimum = block.minimum, inverted = block.inverted;
    /** @param {LuminancePair} pair @param {string} field @param {string} profile @param {TokenPair} [tokens] */
    const check = (pair, field, profile, tokens) => {
      const ratio = contrast(pair);
      const target = tokens ? `${tokens.foreground} or ${tokens.surface}` : `the rendered pair in ${profile}`;
      if (ratio < minimum) add(findings, { code: 'mail-contrast', path: `${path}.${field}`, blockId: id,
        profile, ratio, minimum, message: `Adjust ${target} to reach ${minimum}:1` });
    };
    check(block.light, 'light', 'light', block.light);
    check(block.dark, 'dark', 'dark', block.dark);
    for (let c = 0; !block.invalidSamples && c < CLIENTS.length; c++) {
      const client = CLIENTS[c], inversion = INVERSIONS[client];
      const pair = inverted && readLuminance(read, inverted[client]);
      if (pair) check(pair, `inverted.${client}`, client);
      else add(findings, { code: 'mail-inversion-sample', path: `${path}.inverted.${client}`, blockId: id,
        profile: client, message: `Supply the effective luminance pair after ${inversion} inversion in ${client}` });
    }
    if (block.blended) add(findings, { code: 'mail-dark-blend', path: `${path}.blendsInDark`, blockId: id,
      message: 'Use a contrasting outline or a distinct fill so the CTA or badge remains visible' });
    if (block.transparent) add(findings, {
      code: 'mail-dark-png', path: `${path}.darkOnTransparentPng`, blockId: id,
      message: 'Give the PNG an opaque backing or use artwork that stays legible after inversion',
    });
  }
  return report(findings);
}
