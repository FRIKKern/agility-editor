// Lower bounds for a calibrated column in ten-thousandths of its width. For each pair use the lesser
// of hmtx plus negative kern and HarfBuzz advance(ab) - advance(b), with liga/clig off. Include existing
// eyebrow tracking in both the advance and the column. Divide by the face's full column before taking
// minima across the reader-columns instances and followers. Round down. No fallback or shaping guarantee.
// Rows follow reader-type's space, slim, lowercase and other groups. Uppercase needs just space and other.
const letters = " ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,!?'-";
const capitals = " ABCDEFGHIJKLMNOPQRSTUVWXYZ.,!?'-";
const find = String.prototype.indexOf, apply = Reflect.apply;
const plain = new Uint16Array([
  67, 192, 200, 192, 218, 168, 163, 215, 220, 82, 88, 192, 163, 250,
  220, 224, 178, 224, 196, 166, 171, 214, 189, 290, 180, 174, 174,
  167, 184, 154, 184, 157, 95, 166, 187, 74, 73, 167, 74, 272,
  187, 176, 184, 183, 114, 137, 95, 187, 159, 242, 165, 159, 146,
  62, 62, 86, 140, 65, 92,
  67, 192, 200, 192, 218, 168, 150, 215, 220, 82, 88, 192, 163, 250,
  220, 224, 173, 224, 196, 166, 138, 214, 185, 282, 180, 164, 174,
  167, 184, 154, 184, 157, 88, 166, 187, 74, 73, 167, 74, 272,
  187, 176, 184, 183, 114, 137, 95, 187, 159, 242, 165, 159, 146,
  64, 64, 86, 140, 63, 92,
  67, 184, 194, 192, 218, 168, 144, 215, 220, 78, 88, 174, 139, 250,
  220, 224, 167, 224, 191, 166, 132, 214, 181, 276, 180, 141, 174,
  167, 177, 154, 184, 157, 95, 166, 180, 74, 73, 160, 74, 271,
  179, 173, 182, 183, 106, 137, 95, 187, 159, 239, 158, 159, 146,
  53, 53, 86, 140, 53, 92,
  67, 168, 186, 185, 199, 168, 124, 210, 219, 82, 77, 164, 124, 250,
  220, 214, 133, 222, 186, 166, 139, 206, 160, 251, 173, 122, 171,
  140, 155, 136, 184, 138, 83, 161, 154, 68, 67, 150, 60, 246,
  149, 147, 155, 170, 81, 124, 95, 157, 137, 217, 127, 134, 129,
  44, 44, 86, 140, 41, 70,
]);
const upper = new Uint16Array([
  66, 161, 160, 156, 173, 144, 141, 173, 173, 77, 89, 166, 140, 197,
  173, 181, 137, 181, 165, 137, 148, 173, 161, 221, 161, 157, 149,
  61, 61, 82, 125, 68, 83,
  59, 145, 151, 156, 165, 144, 119, 173, 173, 75, 89, 149, 109, 197,
  173, 176, 124, 176, 157, 137, 120, 170, 141, 209, 152, 126, 146,
  53, 53, 82, 123, 61, 68,
]);

/** @param {string} char @param {number} group @param {boolean} eyebrow */
export function columnFloor(char, group, eyebrow) {
  const alphabet = eyebrow ? capitals : letters;
  const index = apply(find, alphabet, [char]);
  if (index < 0) return 0;
  const row = eyebrow && group ? 1 : group;
  return (eyebrow ? upper : plain)[row * alphabet.length + index];
}
