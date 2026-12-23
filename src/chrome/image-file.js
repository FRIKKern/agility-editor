// An image chosen from the author's computer, as the base64 data URL the page already stores (safePageUrl's PNG,
// JPEG, GIF, WebP and AVIF), or the plain words for why it cannot be. A small one is stored as it was when every part
// of it is accounted for (picture-file.js). Any other still one is drawn again and made smaller here in the browser
// (image-shrink.js). A moving one can't be without stopping it, so it is stored or refused. How many pixels it has is
// read from the file first, so the browser is never asked to open one too large for it. The page's own size limit has
// the last word.
import { pictureMark } from '../model/picture-bytes.js';
import { readPicture } from '../model/picture-file.js';
import { safePageUrl } from '../model/page-url.js';
import { PICTURE_BYTES, shrinkPicture } from './image-shrink.js';
import { withShort } from './said-fit.js';

export const IMAGE_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
export const LOAD_ERROR = withShort('No image could be loaded from this address. '
  + 'Check it, or choose an image from your computer.', 'No image loads from this address.');
const FORMATS = 'Choose a PNG, JPEG, GIF, WebP or AVIF file.';
/** @param {string} name */
export const notAnImage = (name) => withShort(`“${name}” is not an image the page can show. `
  + FORMATS, `“${name}” is not an image.`);
/** @param {string} name */
export const unreadable = (name) => withShort(`“${name}” could not be opened as an image. Choose another file.`,
  'Not added: it can’t be opened. Try another.');
/** @param {string} name */
export const heicPhoto = (name) => withShort(`“${name}” is a HEIC photo, which web pages can’t show. `
  + 'Save it as JPEG and choose that file.', `“${name}” is a HEIC photo. Save it as JPEG.`);
// An opened picture takes 4 bytes a pixel whatever its file takes, so a file of 80 KB can ask for gigabytes. 65 million
// is about 260 MB. The largest phone photos are 50 million (8160 × 6120), and a phone's longest panorama 63.
const MOST_PIXELS = 65e6, LONGEST_SIDE = 32767;
// A still picture stored as it was is opened at its full size by every reader, so a larger one is drawn smaller.
const KEPT_PIXELS = 16e6;
/** @param {string} name @param {number} width @param {number} height */
export const tooManyPixels = (name, width, height) => withShort(`“${name}” is ${width} × ${height} pixels, which is `
  + 'too large to open here. Choose one of at most 65 megapixels.', 'Not added: too big. Use a smaller one.');
export const PAGE_FULL = withShort('There isn’t enough room left on this page for the picture, even made smaller: '
  + 'the page would be over 1 MB. Take another picture off the page, or paste a web address.',
  'Not added: page full. Take out a picture.');
export const PAGE_TIGHT = 'The page is almost full, so this photo lost detail you may notice. '
  + 'For a sharper one, take another picture off the page and choose it again.';
export const MOVING_TOO_LARGE = withShort('This moving picture is too big: with it, the page would be over 1 MB. '
  + 'Making it smaller here would stop it moving. Choose a smaller one, or paste a web address.',
  'Not added: too big. Use a smaller one.');
export const MOVING_HELD = withShort('This moving picture may hold data about where or how it was made that can’t be '
  + 'taken out here. Save it as a GIF and choose that file.', 'Not added: save it as a GIF first.');

export const MAIL_HIDES = 'Some mail programs, such as older Outlook, won’t show it in an email.';
/** Whether a stored picture is of a kind some mail programs leave out. @param {string} src */
export const mailHides = (src) => /^data:image\/(?:webp|avif)[;,]/i.test(src);

/** @param {number} bytes */
export const sizeWords = (bytes) => bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB`
  : `${(bytes / 1e6).toFixed(1)} MB`;

/** @template {'readAsDataURL' | 'readAsArrayBuffer'} How
 * @param {Window & typeof globalThis} win @param {Blob} file @param {How} how
 * @returns {Promise<(How extends 'readAsDataURL' ? string : ArrayBuffer) | null>} */
function read(win, file, how) {
  return new Promise((done) => {
    const reader = new win.FileReader();
    reader.addEventListener('load', () => done(/** @type {any} */ (reader.result)));
    reader.addEventListener('error', () => done(null));
    reader[how](file);
  });
}

/** @typedef {{ src?: string, issue?: string, mark?: string, from?: number, to?: number,
 *   worse?: boolean, width?: number, height?: number }} Chosen
 * `mark` knows the same file again. `from` and `to` are its sizes when it was made smaller, and `worse` says that the
 * page had no room for it to look right. `width` and `height` are the size readers draw it at. */

/** What is wrong with the file by its name and stated kind, before anything is read, or ''. @param {File} file */
export function kindIssue({ type, name }) {
  if (type === 'image/svg+xml') {
    return withShort('SVG files can’t be added from your computer. ' + FORMATS,
      'Not an SVG file. Choose a PNG or JPEG.');
  }
  if (/^image\/hei[cf]/.test(type) || /\.hei[cf]$/i.test(name)) return heicPhoto(name);
  return IMAGE_TYPES.split(',').includes(type) ? '' : notAnImage(name);
}

/**
 * The chosen file as `{ src }`, or `{ issue }` saying what is wrong with it. Never rejects.
 * @param {Window & typeof globalThis} win @param {File} file
 * @param {(src: string) => boolean} [fits] whether the page can be saved with it
 * @param {AbortSignal} [given] aborts when it is given up: then the answer is of no use
 * @returns {Promise<Chosen>}
 */
export async function readImageFile(win, file, fits = () => true, given = undefined) {
  const wrong = kindIssue(file);
  if (wrong) return { issue: wrong };
  const bytes = await read(win, file, 'readAsArrayBuffer');
  const picture = bytes && readPicture(new Uint8Array(bytes));
  if (!picture) return { issue: unreadable(file.name) };
  const { type, width, height, moving, clean } = picture;
  if (!width) return { issue: unreadable(file.name) };
  if (width * height > MOST_PIXELS || Math.max(width, height) > LONGEST_SIDE)
    return { issue: tooManyPixels(file.name, width, height) };
  if (moving && !clean) return { issue: MOVING_HELD };
  const url = async (/** @type {Blob} */ blob) => safePageUrl(await read(win, blob, 'readAsDataURL'), true);
  /** Opened as a reader's browser will. @param {string} src */
  const opened = async (src) => {
    const probe = new win.Image();
    probe.src = src;
    await probe.decode();
    return { src, width: probe.naturalWidth, height: probe.naturalHeight };
  };
  try {
    const mark = pictureMark(new Uint8Array(bytes));
    if (clean && (moving || (clean.length <= PICTURE_BYTES && width * height <= KEPT_PIXELS))) {
      const shown = await opened(await url(new win.Blob([/** @type {any} */ (clean)], { type })));
      if (fits(shown.src)) return { ...shown, mark };
      if (moving) return { issue: MOVING_TOO_LARGE };
    }
    // The browser reads the whole file here, since what says which way up it goes is not in the clean one.
    const small = await shrinkPicture(win, new win.Blob([bytes], { type }), async (blob) => fits(await url(blob)),
      given);
    if (!small) return { issue: PAGE_FULL };
    const { blob, worse } = small;
    return { ...await opened(await url(blob)), mark, from: file.size, to: blob.size, worse };
  } catch {
    return { issue: unreadable(file.name) };
  }
}
