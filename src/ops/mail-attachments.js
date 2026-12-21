// A selected file travels with the email, separate from the HTML byte budget. A MIME writer
// can use these parts directly. The frame resolves only the matching raster parts locally.
import { safePageUrl } from '../model/page-url.js';
import { append } from './mail-render-read.js';

/** @typedef {{ cid: string, contentType: string, content: string, encoding: 'base64',
 *   contentDisposition: 'inline' }} Attachment */
const apply = Reflect.apply, exec = RegExp.prototype.exec;
const lower = String.prototype.toLowerCase, slice = String.prototype.slice;
const decode = typeof atob === 'function' ? atob : undefined;
const FILE = /^data:(image\/(?:png|gif|jpeg|webp|avif));base64,([a-z0-9+/]+={0,2})$/i;
const signature = {
  'image/png': /^\x89PNG\r\n\x1a\n/,
  'image/gif': /^GIF8[79]a/,
  'image/jpeg': /^\xff\xd8\xff/,
  'image/webp': /^RIFF[\s\S]{4}WEBP/,
  'image/avif': /^[\s\S]{4}ftyp(?:avif|avis|mif1)/,
};

/** Screen out placeholders and mismatched types. Decoding the picture belongs to the mail client.
 * @param {unknown} src */
function raster(src) {
  const file = apply(exec, FILE, [safePageUrl(src, true)]);
  if (!file || !decode || file[2].length < 16 || file[2].length % 4) return;
  const contentType = apply(lower, file[1], []), content = file[2];
  const bytes = decode(apply(slice, content, [0, 16]));
  if (apply(exec, signature[contentType], [bytes])) return { contentType, content };
}

/** @param {number} index */
export const pictureId = index => `agility-${index + 1}@article.invalid`;

/** @param {Attachment[]} parts @param {unknown} src */
export function attachPicture(parts, src) {
  const file = raster(src);
  if (!file) return '';
  const cid = pictureId(parts.length);
  append(parts, { ...file, cid, encoding: 'base64', contentDisposition: 'inline' });
  return 'cid:' + cid;
}

/** Resolve Content-IDs only for the sandbox. Nothing from an attachment can become another attribute.
 * @param {string} html @param {Attachment[]} parts */
export function previewPictures(html, parts) {
  return html.replace(/<img src="cid:agility-([1-9]\d*)@article\.invalid"/g, (tag, index) => {
    const part = parts[Number(index) - 1];
    if (!part || part.cid !== pictureId(Number(index) - 1)) return tag;
    const src = `data:${part.contentType};base64,${part.content}`;
    return raster(src) ? `<img src="${src}"` : tag;
  });
}
