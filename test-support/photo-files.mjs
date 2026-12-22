// Made-up photos as files, for tests that choose one from the computer: drawn in the test's own Chrome
// (photo-scene.mjs), with what a phone writes beside a picture added here. No real place, camera or person.
import { openTab } from '../src/element/chrome-harness.mjs';
import { drawPhoto } from './photo-scene.mjs';

/** What must never be stored: a made-up camera and a made-up place. */
export const CAMERA = 'Testphone 12', PLACE = 'PLACE-00N-00E';

/** An Exif part (TIFF, little-endian) that turns the picture and names a camera and a place. @param {number} turn */
export function exif(turn) {
  const make = Buffer.from(`${CAMERA}\0\0`), place = Buffer.from(`${PLACE}\0`);
  const head = Buffer.alloc(8 + 2 + 36 + 4);
  head.write('II*\0');
  head.writeUInt32LE(8, 4);
  head.writeUInt16LE(3, 8);
  /** @param {number} i @param {number[]} entry tag, type, count, value */
  const entry = (i, [tag, type, count, value]) => {
    head.writeUInt16LE(tag, 10 + i * 12);
    head.writeUInt16LE(type, 12 + i * 12);
    head.writeUInt32LE(count, 14 + i * 12);
    head.writeUInt32LE(value, 18 + i * 12);
  };
  entry(0, [0x010e, 2, place.length, head.length + make.length]);
  entry(1, [0x010f, 2, make.length, head.length]);
  entry(2, [0x0112, 3, 1, turn]);
  return Buffer.concat([Buffer.from('Exif\0\0'), head, make, place]);
}

/** A JPEG part. @param {number} mark @param {Buffer} data */
export function part(mark, data) {
  const size = data.length + 2;
  return Buffer.concat([Buffer.from([0xff, mark, size >> 8, size & 255]), data]);
}

/** The JPEG as a phone writes it. @param {Buffer} jpeg @param {number} turn 1 upright, 6 held upright */
export const fromPhone = (jpeg, turn) => Buffer.concat([jpeg.subarray(0, 2), part(0xe1, exif(turn)), jpeg.subarray(2)]);

/**
 * Draws photos in a tab of their own, so the page under test does no work for them.
 * @param {number} port @param {{ type: string, quality?: number, turned?: boolean, width: number, height: number,
 *   seed: number, grain?: number, clear?: boolean }[]} wanted `turned` stores an upright photo lying on its side
 * @returns {Promise<Buffer[]>}
 */
export async function drawPhotos(port, wanted) {
  const tab = await openTab(port, { timeoutMs: 120000 }), files = [];
  try {
    for (const want of wanted) {
      const text = await tab.evaluate(`(async (want) => {
        let canvas = (${drawPhoto})(want);
        if (want.turned) {
          const side = Object.assign(document.createElement('canvas'), { width: want.height, height: want.width });
          const context = side.getContext('2d');
          context.translate(0, want.width);
          context.rotate(-Math.PI / 2);
          context.drawImage(canvas, 0, 0);
          canvas = side;
        }
        const blob = await new Promise((done) => canvas.toBlob(done, want.type, want.quality));
        return new Promise((done) => {
          const reader = new FileReader();
          reader.onload = () => done(reader.result.split(',')[1]);
          reader.readAsDataURL(blob);
        });
      })(${JSON.stringify(want)})`);
      files.push(Buffer.from(text, 'base64'));
    }
  } finally {
    await tab.close();
  }
  return files;
}

/** Runs in the page: how alike the original file and the stored picture look at `shown` device pixels across, from
 * 0 to 1 (SSIM on brightness, 8×8 squares: the mean and the worst twentieth), what the stored one's corners are, and
 * its size. `sheet` holds the two side by side, pixel for pixel.
 * @param {{ original: string, stored: string, shown: number }} pair two data URLs */
export async function comparePictures({ original, stored, shown }) {
  const open = async (/** @type {string} */ url) => createImageBitmap(await (await fetch(url)).blob());
  const [a, b] = [await open(original), await open(stored)];
  const size = [shown, Math.round(shown * a.height / a.width)];
  /** @param {ImageBitmap} from */
  const draw = (from) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] });
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(from, 0, 0, size[0], size[1]);
    return { canvas, data: context.getImageData(0, 0, size[0], size[1]).data };
  };
  const one = draw(a), two = draw(b), all = [];
  const light = (/** @type {Uint8ClampedArray} */ d, /** @type {number} */ i) =>
    d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  for (let y = 0; y + 8 <= size[1]; y += 8) for (let x = 0; x + 8 <= size[0]; x += 8) {
    let p = 0, q = 0, pp = 0, qq = 0, pq = 0;
    for (let i = 0; i < 64; i++) {
      const at = ((y + (i >> 3)) * size[0] + x + (i & 7)) * 4, m = light(one.data, at), n = light(two.data, at);
      p += m / 64; q += n / 64; pp += m * m / 64; qq += n * n / 64; pq += m * n / 64;
    }
    all.push((2 * p * q + 6.5025) * (2 * (pq - p * q) + 58.5225)
      / ((p * p + q * q + 6.5025) * (pp - p * p + qq - q * q + 58.5225)));
  }
  all.sort((m, n) => m - n);
  const corner = (/** @type {number} */ x, /** @type {number} */ y) => {
    const at = (Math.round(y * (size[1] - 1)) * size[0] + Math.round(x * (size[0] - 1))) * 4;
    const [r, g, blue] = two.data.subarray(at, at + 3);
    return r > 180 && g > 150 ? 'yellow' : r > g && r > blue ? 'red' : g > blue ? 'green' : 'blue';
  };
  const sheet = Object.assign(document.createElement('canvas'), { width: 1400, height: 700 });
  const paint = /** @type {CanvasRenderingContext2D} */ (sheet.getContext('2d'));
  [one, two].forEach(({ canvas }, i) => paint.drawImage(canvas, (size[0] - 700) / 2, size[1] * 0.42, 700, 700,
    i * 700, 0, 700, 700));
  return { alike: all.reduce((sum, v) => sum + v, 0) / all.length, worst: all[Math.floor(all.length / 20)],
    width: b.width, height: b.height,
    // How solid the picture is at the middle of its top edge: 0 where a see-through one shows the page.
    solid: two.data[(Math.round(size[1] * 0.02) * size[0] + (size[0] >> 1)) * 4 + 3],
    corners: [corner(0.02, 0.02), corner(0.98, 0.02), corner(0.98, 0.98), corner(0.02, 0.98)],
    sheet: sheet.toDataURL('image/jpeg', 0.95) };
}
