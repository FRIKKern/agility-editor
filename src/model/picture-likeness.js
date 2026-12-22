// How alike two pictures of the same size look, from 0 to 1: the mean of SSIM on brightness over 8×8 squares. It tells
// a photo that a smaller file still shows well from one so full of detail that it needs more room. Pure.

const SIDE = 8, COUNT = SIDE * SIDE;
// The two usual constants for 8-bit brightness, which keep flat squares from dividing by almost nothing.
const EVEN = (0.01 * 255) ** 2, ROUGH = (0.03 * 255) ** 2;

/** @param {ArrayLike<number>} one RGBA @param {ArrayLike<number>} two RGBA @param {number} width
 * @param {number} height @returns {number} 1 when there is no whole square to compare */
export function pictureLikeness(one, two, width, height) {
  let total = 0, squares = 0;
  for (let top = 0; top + SIDE <= height; top += SIDE) {
    for (let left = 0; left + SIDE <= width; left += SIDE) {
      let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
      for (let y = top; y < top + SIDE; y++) {
        for (let x = left, at = (y * width + left) * 4; x < left + SIDE; x++, at += 4) {
          const p = one[at] * 0.299 + one[at + 1] * 0.587 + one[at + 2] * 0.114;
          const q = two[at] * 0.299 + two[at + 1] * 0.587 + two[at + 2] * 0.114;
          a += p;
          b += q;
          aa += p * p;
          bb += q * q;
          ab += p * q;
        }
      }
      a /= COUNT;
      b /= COUNT;
      const spread = aa / COUNT - a * a + bb / COUNT - b * b, shared = ab / COUNT - a * b;
      total += (2 * a * b + EVEN) * (2 * shared + ROUGH) / ((a * a + b * b + EVEN) * (spread + ROUGH));
      squares++;
    }
  }
  return squares ? total / squares : 1;
}
