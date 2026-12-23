// What a person does, for every-letter.mjs: named moments, and work at random. For any editor; it imports nothing.

/** @typedef {import('./every-letter.mjs').Step} Step */

/** An ordinary day, and an odd one. @type {Record<string, Step[]>} */
export const MOMENTS = {
  'write, and leave with Escape': [['press', 0], ['type', 3], ['Escape']],
  'write, and press in another text': [['press', 0], ['type', 3], ['press', 1], ['type', 2], ['press', 0], ['type', 1]],
  'press in the text that is open': [['press', 0], ['type', 2], ['press', 0], ['type', 2]],
  'write on after Undo': [['press', 0], ['type', 2], ['Escape'], ['press', 0], ['Undo'], ['type', 2]],
  'write on after Undo and Redo': [['press', 0], ['type', 2], ['Undo'], ['Redo'], ['type', 2], ['Escape']],
  'Undo in a text just opened, after work in another': [['press', 0], ['type', 2], ['press', 1], ['Undo'], ['type', 2]],
  'new paragraphs': [['press', 0], ['type', 2], ['Enter'], ['type', 2], ['Enter'], ['type', 2], ['Escape']],
  'Undo of a new paragraph, and write on': [['press', 0], ['type', 1], ['Enter'], ['type', 2], ['Undo'], ['type', 2]],
  'Enter, and Undo at once': [['press', 0], ['type', 2], ['Enter'], ['Undo'], ['type', 2], ['Escape']],
  'Redo with new words in the text': [['press', 0], ['type', 3], ['Redo'], ['type', 1], ['Escape']],
  'Redo twice': [['press', 0], ['type', 3], ['Undo'], ['Redo'], ['Redo'], ['type', 1], ['Escape']],
  'Enter in the middle of a word': [['press', 0], ['type', 4], ['Left'], ['Left'], ['Enter'], ['type', 1], ['Undo'],
    ['Redo'], ['Escape']],
  'write in the middle of a word': [['press', 0], ['type', 4], ['Left'], ['Left'], ['type', 2], ['not last'],
    ['press', 1]],
  'words with a space between': [['press', 0], ['type', 2], ['space'], ['type', 2], ['Enter'], ['type', 1], ['space'],
    ['type', 2], ['Undo'], ['type', 1], ['space'], ['type', 1], ['Escape']],
  'Undo of a new paragraph that ends as the one above': [['press', 0], ['type', 2], ['full stop'], ['Enter'],
    ['type', 2], ['full stop'], ['Undo'], ['type', 2], ['last'], ['Escape']],
  'Backspace in a new, empty paragraph': [['press', 0], ['type', 3], ['Enter'], ['Backspace'], ['type', 1], ['Escape']],
  'Backspace to nothing, and write on': [['press', 0], ['Enter'], ['type', 2], ['Backspace'], ['Backspace'],
    ['Backspace'], ['type', 2], ['Escape']],
};

/** Words marked, deleted twice in a row and pasted, for a page that has `at`, `mark` and `paste`.
 * @type {Record<string, Step[]>} */
export const MARKED = {
  'write over marked words': [['press', 0], ['type', 4], ['mark', 2], ['type', 2], ['Escape']],
  'write over marked words in the middle, and Undo': [['press', 0], ['type', 5], ['Left'], ['mark', 2], ['type', 1],
    ['Undo'], ['Redo'], ['type', 1], ['Escape']],
  'write over the whole text': [['press', 0], ['type', 3], ['mark', 'all'], ['type', 2], ['Undo'], ['type', 1]],
  'Backspace over marked words, and once more': [['press', 0], ['type', 5], ['Left'], ['mark', 2], ['Backspace'],
    ['Backspace'], ['type', 1], ['Escape']],
  'Delete over marked words, and once more': [['press', 0], ['type', 5], ['Left'], ['Left'], ['mark', 2], ['Delete'],
    ['Delete'], ['type', 1], ['Escape']],
  'Backspace twice in a row': [['press', 0], ['type', 5], ['Left'], ['Backspace'], ['Backspace'], ['type', 1],
    ['press', 1]],
  'Delete twice in a row': [['press', 0], ['type', 5], ['Left'], ['Left'], ['Left'], ['Delete'], ['Delete'],
    ['type', 1], ['press', 1]],
  'Delete last in a text': [['press', 0], ['type', 2], ['Delete'], ['Delete'], ['type', 1], ['press', 1], ['type', 1]],
  'Backspace first in a text': [['press', 0], ['type', 3], ['Enter'], ['type', 2], ['Left'], ['Left'], ['Backspace'],
    ['Backspace'], ['type', 1], ['Escape']],
  'Enter over marked words': [['press', 0], ['type', 5], ['Left'], ['mark', 2], ['Enter'], ['type', 1], ['Undo'],
    ['Redo'], ['Escape']],
  'paste in the middle of a word': [['press', 0], ['type', 4], ['Left'], ['paste', 3], ['type', 1], ['Undo'], ['Redo'],
    ['Escape']],
  'paste over marked words': [['press', 0], ['type', 4], ['mark', 2], ['paste', 2], ['Undo'], ['type', 1], ['Escape']],
  'paste lines': [['press', 0], ['type', 3], ['Left'], ['paste lines', 3], ['type', 1], ['press', 1], ['type', 1]],
  'paste lines in a new paragraph': [['press', 0], ['type', 1], ['Enter'], ['paste lines', 3], ['Enter'], ['type', 1],
    ['Undo'], ['Redo'], ['Escape']],
  'mark, and leave': [['press', 0], ['type', 3], ['mark', 'all'], ['press', 1], ['type', 1], ['mark', 1], ['Escape']],
};

/** Moments with something from outside in them: before the text is left, after it, and while a new one is open.
 * @param {string} what a name in `happens` @returns {Record<string, Step[]>} */
export const momentsWith = (what) => ({
  [`${what}, while another text is on its way`]: [['press', 1], ['type', 2], ['press', 0], ['type', 2],
    ['happens', what], ['type', 2], ['Escape']],
  [`${what}, in the middle of a word`]: [['press', 0], ['type', 2], ['happens', what], ['type', 2], ['Escape']],
  [`${what}, right after a text is left`]: [['press', 0], ['type', 2], ['press', 1], ['happens', what], ['type', 2]],
  [`${what}, in a new paragraph`]: [['press', 0], ['type', 1], ['Enter'], ['happens', what], ['type', 2], ['Escape']],
  [`${what}, after Undo`]: [['press', 0], ['type', 2], ['Undo'], ['happens', what], ['type', 2], ['Escape']],
});

/** A way out of a text that comes under `happens`: a press beside it, a button, the phone's keyboard that is closed.
 * The words are kept whatever way it is, after a word and in a new paragraph.
 * @param {string} way @returns {Record<string, Step[]>} */
export const momentsOut = (way) => ({
  [`out by ${way}`]: [['press', 0], ['type', 3], ['happens', way], ['press', 1], ['type', 1]],
  [`out of a new paragraph by ${way}`]: [['press', 0], ['Enter'], ['type', 3], ['happens', way]],
});

/** Work at random, the same for the same seed. Nobody types after Escape: they are done, and press first.
 * @param {number} seed @param {number} length
 * @param {{ texts: number, happens?: string[], marks?: boolean, out?: string[] }} page `marks`: words are marked too,
 *   taken away with Delete, and pasted. `out`: what in `happens` takes them out of the text
 * @returns {Step[]} */
export function atRandom(seed, length, { texts, happens = [], marks = false, out = [] }) {
  let x = seed * 7919 + 13, writing = false;
  const random = (/** @type {number} */ n) => { x = (x * 48271) % 2147483647; return x % n; };
  /** @type {Step[]} */ const steps = [];
  while (steps.length < length) {
    const at = random(marks ? 27 : 20);
    if (!writing || at < 4) { steps.push(['press', random(texts)]); writing = true; }
    else if (at >= 25) steps.push([random(2) ? 'paste' : 'paste lines', 1 + random(3)]);
    else if (at >= 23) for (let n = 1 + random(3); n--;) steps.push([random(2) ? 'Delete' : 'Backspace']);
    else if (at >= 20) steps.push(['mark', random(4) ? 1 + random(4) : 'all']);
    else if (at < 10) steps.push(['type', 1 + random(3)]);
    else if (at < 12) steps.push(['Enter']);
    else if (at < 13) steps.push(['Backspace']);
    else if (at < 15) { steps.push(['Undo']); if (random(2)) steps.push(['Redo']); }
    else if (at === 15 && random(2)) steps.push(random(3) ? ['Left'] : ['Redo']);
    else if (at < 16) { steps.push(['Escape']); writing = false; }
    else if (happens.length) {
      const what = happens[random(happens.length)];
      steps.push(['happens', what]);
      if (out.includes(what)) writing = false;
    }
  }
  return steps;
}
