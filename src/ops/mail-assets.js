import { copyData, isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId } from '../model/surface-id.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {'cid' | 'https' | 'http'} Transport */
/** @typedef {'original' | 'cid' | 'https'} Mode */
/** @typedef {(code: string, path: string, message: string) => void} Report */
/** @typedef {{ transport: Transport, src: string, contentId?: string }} AssetUrl */
/** @typedef {{
 *   source: string, src: string, width: number, height: number, pixelWidth: number, pixelHeight: number,
 *   dpi: number, pixelRatio: number, alt: string, decorative: boolean
 * }} AssetRef */
/** @typedef {{ cid: { contentId: string, source: string }[], https: string[], http: string[] }} Manifest */

const CSS_DPI = 96;
const OUTLOOK_HEAD = '<!--[if mso]><o:OfficeDocumentSettings xmlns:o="urn:schemas-microsoft-com:office:office">' +
  `<o:PixelsPerInch>${CSS_DPI}</o:PixelsPerInch></o:OfficeDocumentSettings><![endif]-->`;
const CID = /^[a-z\d_+-]+(?:\.[a-z\d_+-]+)*(?:@[a-z\d-]+(?:\.[a-z\d-]+)*)?$/i;
const HTTP = /^(https?):\/\/([^/?#]+)/i;
const URL_UNSAFE = /[\s\p{Cc}\p{Cf}\p{Cs}\\<>"]/u;
const ALT_UNSAFE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\p{Cs}]/u;
const VISIBLE = /[^\s\p{Cc}\p{Default_Ignorable_Code_Point}]/u;
const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  '\t': '&#9;', '\n': '&#10;', '\r': '&#13;' };

/** @param {unknown} value @returns {value is number} */
const pixels = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const escape = (value) => value.replace(/[&<>"'\t\n\r]/g, (char) => ENTITY[char]);

/** @template T @param {T} value @returns {Readonly<T>} */
function freezeData(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeData(child);
  }
  return Object.freeze(value);
}

/** @param {unknown} value @returns {AssetUrl | undefined} */
function assetUrl(value) {
  if (typeof value !== 'string' || URL_UNSAFE.test(value)) return;
  if (/^cid:/i.test(value)) {
    let contentId;
    try { contentId = decodeURIComponent(value.slice(4)); } catch { return; }
    if (CID.test(contentId)) return { transport: 'cid', src: `cid:${contentId}`, contentId };
    return;
  }
  const match = HTTP.exec(value);
  if (!match || match[2].includes('@')) return;
  try {
    const { hostname } = new URL(value);
    const transport = /** @type {'https' | 'http'} */ (match[1].toLowerCase());
    const port = /:\d*$/.exec(match[2])?.[0] ?? '';
    return { transport, src: `${transport}://${hostname}${port}${value.slice(match[0].length)}` };
  } catch { return; }
}

/** @param {unknown} value @param {string} path @param {Report} report @param {Transport} [transport] */
function readUrl(value, path, report, transport) {
  const url = assetUrl(value);
  if (url && (!transport || transport === url.transport)) return url;
  report('mail-asset-url', path, transport ? `Use a valid ${transport}: asset URL.` :
    'Use an absolute https:, http:, or cid: asset URL.');
}

/** @param {Record<string, unknown>} asset @param {string} path @param {Report} report */
function dimensions(asset, path, report) {
  const { width, height } = asset;
  if (!pixels(width)) report('mail-asset-size', `${path}.width`, 'Pin the CSS width to a positive integer.');
  if (!pixels(height)) report('mail-asset-size', `${path}.height`, 'Pin the CSS height to a positive integer.');
  if (!pixels(width) || !pixels(height)) return;

  const hasBacking = asset.pixelWidth !== undefined || asset.pixelHeight !== undefined;
  const { pixelWidth, pixelHeight } = hasBacking ? asset : { pixelWidth: width, pixelHeight: height };
  if (!pixels(pixelWidth) || !pixels(pixelHeight) || pixelWidth < width || pixelHeight < height ||
    BigInt(pixelWidth) * BigInt(height) !== BigInt(pixelHeight) * BigInt(width)) {
    report('mail-asset-density', path, 'Supply both backing dimensions at a common scale of at least 1×.');
    return;
  }
  const pixelRatio = pixelWidth / width;
  return { width, height, pixelWidth, pixelHeight, pixelRatio, dpi: CSS_DPI * pixelRatio };
}

/** @param {Record<string, unknown>} asset @param {string} path @param {Report} report */
function alternativeText(asset, path, report) {
  const { alt, decorative } = asset;
  if (decorative !== undefined && typeof decorative !== 'boolean') {
    report('mail-asset-decorative', `${path}.decorative`, 'Use a boolean decorative flag.');
  }
  if (decorative === true) return '';
  if (typeof alt === 'string' && !ALT_UNSAFE.test(alt) && VISIBLE.test(alt)) return alt;
  report('mail-asset-alt', `${path}.alt`, 'Give the media visible, plain alt text.');
}

/** @param {unknown} input @param {string} path @param {Mode} mode @param {Report} report */
function resolveAsset(input, path, mode, report) {
  if (!isDataRecord(input)) {
    report('mail-asset-record', path, 'Supply a media reference record.');
    return;
  }
  const origin = readUrl(input.src, `${path}.src`, report);
  const cid = input.cid === undefined ? undefined : readUrl(
    typeof input.cid === 'string' && CID.test(input.cid) ? `cid:${input.cid}` : undefined,
    `${path}.cid`, report, 'cid');
  const https = input.https === undefined ? undefined : readUrl(input.https, `${path}.https`, report, 'https');
  const selected = mode === 'original' ? origin
    : (mode === 'cid' ? cid : https) ?? (origin?.transport === mode ? origin : undefined);
  if (origin && !selected) report('mail-asset-transport', path, `Supply a ${mode}: reference for this media.`);
  const size = dimensions(input, path, report);
  const alt = alternativeText(input, path, report);
  if (!origin || !selected || !size || alt === undefined) return;
  const ref = { source: origin.src, src: selected.src, ...size, alt, decorative: input.decorative === true };
  return { selected, ref };
}

/** @param {Record<string, PropertyDescriptor>} fields @param {string[]} optional */
function omitUndefined(fields, optional) {
  for (const key of optional) {
    const field = fields[key];
    if (field?.enumerable && Object.hasOwn(field, 'value') && field.value === undefined) delete fields[key];
  }
}

/** Omit absent optionals using descriptors so the data validator still sees accessors and hidden fields.
 * @param {unknown} input
 */
function normalizeRequest(input) {
  if (!isDataRecord(input)) return input;
  const fields = Object.getOwnPropertyDescriptors(input);
  omitUndefined(fields, ['surface', 'mode']);
  const assets = fields.assets;
  if (assets?.enumerable && Object.hasOwn(assets, 'value') && Array.isArray(assets.value) &&
    Object.getPrototypeOf(assets.value) === Array.prototype) {
    const slots = Object.getOwnPropertyDescriptors(/** @type {object} */ (assets.value));
    for (const slot of Object.values(slots)) {
      if (!slot.enumerable || !Object.hasOwn(slot, 'value') || !isDataRecord(slot.value)) continue;
      const asset = Object.getOwnPropertyDescriptors(slot.value);
      omitUndefined(asset, ['alt', 'cid', 'decorative', 'https', 'pixelHeight', 'pixelWidth']);
      slot.value = Object.create(null, asset);
    }
    assets.value = Object.defineProperties([], slots);
  }
  return Object.create(null, fields);
}

/** @param {unknown} input @param {Report} report @returns {{ mode: Mode, assets: unknown[] } | undefined} */
function requestData(input, report) {
  const rejected = new TypeError('Expected plain email asset data');
  let request;
  try {
    request = input === undefined ? undefined : copyData(normalizeRequest(input), 'input', (path, message) => {
      report('mail-asset-data', path, message);
      throw rejected;
    });
  } catch (error) {
    if (error !== rejected) throw error;
    return;
  }
  if (!isDataRecord(request)) {
    report('mail-asset-input', 'input', 'Supply a record with an asset list.');
    return;
  }
  const { surface = 'email', mode = 'original', assets } = request;
  if (!isTier1Surface(surface) || normalizeSurfaceId(surface) !== 'email') {
    report('mail-asset-surface', 'input.surface', 'Use the email or mail surface.');
  }
  if (mode !== 'original' && mode !== 'cid' && mode !== 'https') {
    report('mail-asset-mode', 'input.mode', 'Use original, cid, or https transport.');
    return;
  }
  if (!Array.isArray(assets)) {
    report('mail-asset-list', 'input.assets', 'Supply an ordered asset list.');
    return;
  }
  return { mode, assets };
}

/**
 * Plan an ordered list of visual media uses from { surface?, mode?, assets }.
 * Each use needs src, width and height in CSS pixels, and alt or decorative: true. Optional pixelWidth and
 * pixelHeight describe the backing raster. Optional cid (a bare Content-ID token with an optional @domain)
 * and https select alternate delivery URLs in the corresponding mode. The CID manifest names the sources
 * the sender needs to attach.
 * @param {unknown} input
 */
export function planMailAssets(input) {
  /** @type {Finding[]} */ const findings = [];
  /** @type {Report} */ const report = (code, path, message) => { findings.push({ code, path, message }); };
  const request = requestData(input, report);
  /** @type {AssetRef[]} */ const refs = [];
  /** @type {Map<string, string>} */ const cid = new Map();
  const remote = { https: new Set(), http: new Set() };
  for (const [index, asset] of (request?.assets ?? []).entries()) {
    const path = `input.assets[${index}]`;
    const resolved = resolveAsset(asset, path, request.mode, report);
    if (!resolved) continue;
    const { ref, selected } = resolved;
    refs.push(ref);
    if (selected.transport === 'cid') {
      const prior = cid.get(selected.contentId);
      if (prior !== undefined && prior !== ref.source) {
        report('mail-asset-cid-conflict', path, 'A Content-ID must identify a single asset source.');
      } else cid.set(selected.contentId, ref.source);
    } else remote[selected.transport].add(ref.src);
  }

  const surface = /** @type {const} */ ('email');
  if (findings.length) return freezeData({ ok: false, surface, findings, manifest: null, refs: [], outlookHead: '' });
  /** @type {Manifest} */ const manifest = {
    cid: [...cid.keys()].sort().map((contentId) => ({ contentId, source: cid.get(contentId) })),
    https: [...remote.https].sort(), http: [...remote.http].sort(),
  };
  return freezeData({ ok: true, surface, findings, manifest, refs, outlookHead: refs.length ? OUTLOOK_HEAD : '' });
}

/** @param {AssetRef} ref */
function attributes({ src, alt, width, height, dpi, pixelRatio }) {
  return `src="${escape(src)}" alt="${escape(alt)}" width="${width}" height="${height}"` +
    ` style="width:${width}px;height:${height}px;" data-dpi="${dpi}" data-pixel-ratio="${pixelRatio}"`;
}

/** Rewrite media uses to their selected delivery URLs and add serialized HTML attributes for each.
 * Insert outlookHead once in the message head. The attribute string is for the visual (image or poster) tag.
 * @param {unknown} input
 */
export function rewriteMailAssetRefs(input) {
  const plan = planMailAssets(input);
  return freezeData({ ...plan, refs: plan.refs.map((ref) => ({ ...ref, attributes: attributes(ref) })) });
}

/** Audit the same source and delivery rules applied when planning or rewriting. @param {unknown} input */
export function auditMailAssets(input) {
  const { ok, surface, findings } = planMailAssets(input);
  return freezeData({ ok, surface, findings });
}
