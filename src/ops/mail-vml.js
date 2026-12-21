// Outlook's VML boxes beside their HTML fallbacks. The options are read once per call as own data, and every String,
// Number, Math and URL member the builders use is the one mail-vml-read.js took at load (see that file).
import {
  floor, isInteger, least, matches, option, readOptions, round, SavedRangeError, SavedTypeError, trimmed,
} from './mail-vml-read.js';
import { emailSurface, escape, safeUrl } from './mail-vml-text.js';

export { auditVmlFallback } from './mail-vml-audit.js';

/** @typedef {'email' | 'mail'} Surface */
/** @typedef {{ surface?: Surface, width?: number, height?: number, fillColor?: string, textColor?: string }} Box */

const MSO = '<!--[if mso]>';
const END = '<![endif]-->';
const HTML = '<!--[if !mso]><!-->';
const VML = 'xmlns:v="urn:schemas-microsoft-com:vml"';
const SWATCH = /^#[\da-f]{6}$/i;

/** @param {unknown} value @param {boolean} [image] */
function urlAttribute(value, image = false) {
  if (!safeUrl(value, image)) throw new SavedTypeError('Unsafe email URL');
  return escape(value);
}

/** @param {unknown} value @param {number} [min] @param {number} [max] @returns {number} */
function pixels(value, min = 1, max = 4096) {
  if (!isInteger(value) || /** @type {number} */ (value) < min || /** @type {number} */ (value) > max) {
    throw new SavedRangeError('Pixel dimension out of range');
  }
  return /** @type {number} */ (value);
}

/** @param {unknown} value @returns {string | undefined} */
function swatch(value) {
  if (value !== undefined && (typeof value !== 'string' || !matches(SWATCH, value))) {
    throw new SavedTypeError('Expected a six-digit theme swatch');
  }
  return /** @type {string | undefined} */ (value);
}

/** Render a linked Outlook shape and HTML anchor using optional theme swatches.
 * @param {Box & { href: string, label: string, radius?: number }} options
 */
export function buildMsoButton(options) {
  if (options === undefined) throw new SavedTypeError('Expected button options');
  const given = readOptions(options, []);
  emailSurface(option(given, 'surface', 'email'));
  const url = urlAttribute(option(given, 'href')), text = escape(option(given, 'label'));
  if (!trimmed(text)) throw new SavedTypeError('Missing button label');
  const w = pixels(option(given, 'width', 200)), h = pixels(option(given, 'height', 44));
  const maxRadius = floor(least(w, h) / 2), radius = option(given, 'radius');
  const r = pixels(radius === undefined ? least(6, maxRadius) : radius, 0, maxRadius);
  const arc = round(200 * r / least(w, h));
  const fill = swatch(option(given, 'fillColor')), ink = swatch(option(given, 'textColor'));
  const color = ink ? `color:${ink};` : '';
  const size = `width:${w}px;height:${h}px;`;
  const paint = fill ? `background-color:${fill};border:0;` : 'border:1px solid;';
  const frame = fill ? `fillcolor="${fill}" stroked="f"` : 'filled="f"';
  return MSO + `<v:roundrect ${VML} xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}"` +
    ` style="${size}v-text-anchor:middle;" arcsize="${arc}%" ${frame}>` +
    `<w:anchorlock/><center style="${color}">${text}</center></v:roundrect>` + END + HTML +
    `<a href="${url}" style="display:inline-block;box-sizing:border-box;max-width:100%;${size}line-height:${h}px;` +
    `text-align:center;text-decoration:none;border-radius:${r}px;${paint}${color}">${text}</a><!--${END}`;
}

/** Render plain text in a VML textbox and HTML table. Heroes default to a fixed height.
 * @param {string} text @param {Box & {
 *   kind?: 'card' | 'hero' | 'container', heading?: string, backgroundUrl?: string
 * }} [options]
 */
export function wrapMsoContainer(text, options = undefined) {
  const given = readOptions(options, [text]);
  emailSurface(option(given, 'surface', 'email'));
  const kind = option(given, 'kind', 'container'), heading = option(given, 'heading');
  const height = option(given, 'height', kind === 'hero' ? 280 : undefined);
  const backgroundUrl = option(given, 'backgroundUrl');
  if (kind !== 'card' && kind !== 'hero' && kind !== 'container') throw new SavedRangeError('Unknown container kind');
  const body = escape(text);
  const title = heading === undefined ? '' : escape(heading);
  if (!trimmed(body) && !trimmed(title)) throw new SavedTypeError('Missing container content');
  const w = pixels(option(given, 'width', 600)), h = height === undefined ? 0 : pixels(height);
  const src = backgroundUrl === undefined ? '' : urlAttribute(backgroundUrl, true);
  const fill = swatch(option(given, 'fillColor')), ink = swatch(option(given, 'textColor'));
  const size = h ? `height:${h}px;` : '';
  const frame = fill ? ` fillcolor="${fill}"` : src ? '' : ' filled="f"';
  const image = src ? `<v:fill type="frame" aspect="atleast" src="${src}"/>` : '';
  const fit = h ? '' : ' style="mso-fit-shape-to-text:true;"';
  const paint = fill ? `background-color:${fill};` : '';
  const color = ink ? `color:${ink};` : '';
  const bg = src ? ` background="${src}"` : '';
  const cover = src && 'background-position:center;background-size:cover;';
  const level = kind === 'hero' ? 1 : 2;
  const content = (title ? `<h${level}>${title}</h${level}>` : '') + (body ? `<p>${body}</p>` : '');
  return MSO + `<v:rect ${VML} stroked="f"${frame} style="width:${w}px;${size}">${image}` +
    `<v:textbox inset="0,0,0,0"${fit}><div style="${color}">${content}</div></v:textbox></v:rect>` + END + HTML +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"` +
    ` style="width:100%;max-width:${w}px;"><tr><td${bg} style="${size}${paint}${color}${cover}">` +
    `${content}</td></tr></table><!--${END}`;
}
