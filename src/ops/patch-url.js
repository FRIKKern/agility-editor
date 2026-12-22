// The addresses an edit may write: a link's, and a picture's, which may also be a picture saved in the page.
import { canParseHttp, safeContactUrl } from '../model/page-url.js';

const UNSAFE_URL = /[\s\\<>"`\p{Cc}\p{Cf}\p{Cs}]|%(?:[01][\da-f]|7f)/iu;
const HTTP_URL = /^https?:\/\/[^/?#]/i;
const RASTER_DATA = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,([a-z\d+/]+)(={0,2})$/i;

function safeUrl(value, image) {
  if (typeof value !== 'string' || UNSAFE_URL.test(value)) return false;
  if (/^\/(?!\/)/.test(value) || (!image && value.startsWith('#'))) return true;
  if (HTTP_URL.test(value)) return canParseHttp(value);
  const raster = image && RASTER_DATA.exec(value);
  if (!raster) return false;
  const [, payload, padding] = raster;
  return payload.length % 4 !== 1 && (!padding || (payload.length + padding.length) % 4 === 0);
}

export const isActionHref = (value) => safeUrl(value, false) || !!safeContactUrl(value);
export const isImageSrc = (value) => safeUrl(value, true);
