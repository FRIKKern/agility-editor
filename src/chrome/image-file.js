// An image chosen from the author's computer, read as the base64 data URL the page already stores (safePageUrl's
// PNG, JPEG, GIF, WebP and AVIF), or the plain words for why it cannot be. A file that could never fit in a draft is
// refused before it is read; the inspector then measures the whole draft the way the save does.
import { DRAFT_IMAGE_TOO_LARGE, MAX_DRAFT_BYTES } from '../model/draft-size.js';
import { safePageUrl } from '../model/page-url.js';

export const IMAGE_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
export const LOAD_ERROR = 'No image could be loaded from this address. '
  + 'Check it, or choose an image from your computer.';
const FORMATS = 'Choose a PNG, JPEG, GIF, WebP or AVIF file.';
/** @param {string} name */
export const notAnImage = (name) => `“${name}” is not an image the page can show. `
  + FORMATS;
/** @param {string} name */
export const unreadable = (name) => `“${name}” could not be opened as an image. Choose another file.`;

/** @param {Window & typeof globalThis} win @param {File} file @returns {Promise<string>} */
function dataUrl(win, file) {
  return new Promise((done) => {
    const reader = new win.FileReader();
    reader.addEventListener('load', () => done(String(reader.result)));
    reader.addEventListener('error', () => done(''));
    reader.readAsDataURL(file);
  });
}

/**
 * The chosen file as `{ src }`, or `{ issue }` saying what is wrong with it.
 * @param {Window & typeof globalThis} win @param {File} file @returns {Promise<{ src?: string, issue?: string }>}
 */
export async function readImageFile(win, file) {
  if (file.type === 'image/svg+xml') return { issue: 'SVG files can’t be added from your computer. ' + FORMATS };
  if (!IMAGE_TYPES.split(',').includes(file.type)) return { issue: notAnImage(file.name) };
  // Base64 is four characters for every three bytes, so a file over three quarters of the limit can never fit.
  if (file.size > MAX_DRAFT_BYTES * 0.75) return { issue: DRAFT_IMAGE_TOO_LARGE };
  const src = safePageUrl(await dataUrl(win, file), true);
  if (!src) return { issue: unreadable(file.name) };
  try {
    const probe = new win.Image();
    probe.src = src;
    await probe.decode();
  } catch {
    return { issue: unreadable(file.name) };
  }
  return { src };
}
