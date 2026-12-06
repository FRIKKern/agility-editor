// Pixel art for generated pictures, as rows of stitches ('#' ink, 'o' the rose tongue, '.' none), and the one
// function that turns rows into SVG path data. The dog and hurdle are the README mark's (docs/brand/agility-*.svg);
// the letters are the knitted BARKPARK system: 9 rows tall, 2-column verticals, 1-row horizontals.

/** Maske clearing a jump: the back lifted, front legs reaching, hind legs trailing. 31 x 12 stitches. */
export const DOG = [
  '......###..............#.#.....',
  '.....#...#.............###.....',
  '.....#..##............#####....',
  '......##.#.######.....##.###...',
  '.........##########...########.',
  '........####################...',
  '.......###################.o...',
  '......###################......',
  '...#####################.......',
  '.##.########......########.....',
  '..###................###..###..',
  '.##....................###.....',
];

/** The agility jump: a bar between two winged posts, 21 x 7 stitches; under the dog, 3 columns in and 11 rows down. */
export const HURDLE = [
  '.....#.........#.....',
  '....##.........##....',
  '...#.###########.#...',
  '..#..#.........#..#..',
  '.#...#.........#...#.',
  '#....#.........#....#',
  '######.........######',
];

/** Letters and numerals in the knitted system. */
export const GLYPHS = {
  M: ['##...##', '###.###', '##.#.##', '##.#.##', '##...##', '##...##', '##...##', '##...##', '##...##'],
  0: ['.#####.', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '.#####.'],
  1: ['..##..', '.###..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '######'],
  2: ['.#####.', '##...##', '.....##', '.....##', '....##.', '...##..', '..##...', '.##....', '#######'],
  3: ['.#####.', '##...##', '.....##', '.....##', '..####.', '.....##', '.....##', '##...##', '.#####.'],
  4: ['....##.', '...###.', '..####.', '.##.##.', '##..##.', '#######', '....##.', '....##.', '....##.'],
  5: ['#######', '##.....', '##.....', '######.', '.....##', '.....##', '.....##', '##...##', '.#####.'],
  6: ['.#####.', '##.....', '##.....', '######.', '##...##', '##...##', '##...##', '##...##', '.#####.'],
  7: ['#######', '.....##', '....##.', '...##..', '..##...', '..##...', '..##...', '..##...', '..##...'],
  8: ['.#####.', '##...##', '##...##', '##...##', '.#####.', '##...##', '##...##', '##...##', '.#####.'],
  9: ['.#####.', '##...##', '##...##', '##...##', '.######', '.....##', '.....##', '.....##', '.#####.'],
};

/** A tick, 7 x 6 stitches. */
export const TICK = ['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....'];

/**
 * Path data for the stitches of `rows` that equal `mark`, each stitch `s` units square, the top left at (x, y).
 * Runs on a row become one rectangle, so the output stays small.
 * @param {string[]} rows @param {number} x @param {number} y @param {number} s @param {string} [mark]
 */
export function stitches(rows, x, y, s, mark = '#') {
  let d = '';
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== mark) continue;
      let e = c;
      while (row[e + 1] === mark) e++;
      d += `M${x + c * s} ${y + r * s}h${(e - c + 1) * s}v${s}h-${(e - c + 1) * s}z`;
      c = e;
    }
  });
  return d;
}

/** Rows for a label such as "M0", one column between glyphs. @param {string} text */
export function word(text) {
  const gs = [...text].map((ch) => GLYPHS[ch]);
  if (gs.some((g) => !g)) throw new Error(`no glyph for a character in "${text}"`);
  return gs[0].map((_, r) => gs.map((g) => g[r]).join('..'));
}
