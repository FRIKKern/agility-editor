// The steps an author has taken in an open text, for its own Undo and Redo. A textarea has the browser's, which
// can't be read or carried over: what is typed there is noted here too, so that Undo reaches it once there are marks.

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** The words with their marks, and what was selected. @typedef {{ runs: Run[], from: number, to: number }} State */

export const wordsOf = (/** @type {Run[]} */ runs) => runs.map(({ text }) => text).join('');

/** @param {State} first */
export function writtenSteps(first) {
  let all = [first], at = 0, last = '', end = -1;
  return {
    get now() { return all[at]; },
    /** What stands there, as the text goes on in another box. Words put there without a word of it are a step. */
    set now(next) { if (wordsOf(next.runs) === wordsOf(all[at].runs)) all[at] = next; else this.note(next); },
    /** What was selected just before a change, so that Undo selects it again.
     * @param {number} from @param {number} to */
    before(from, to) { all[at] = { ...all[at], from, to }; },
    /** `kind`: letters of one kind that go on where the last one ended are one step. '' is a step by itself.
     * @param {State} next @param {string} [kind] @param {number} [start] where the change began */
    note(next, kind = '', start = -1) {
      const joins = kind !== '' && kind === last && start === end && at > 0 && at === all.length - 1;
      all = [...all.slice(0, joins ? at : at + 1), next];
      at = all.length - 1;
      [last, end] = [kind, next.to];
    },
    /** The next letter begins a step of its own. */ stop() { last = ''; },
    /** @param {'undo' | 'redo'} side @returns {State | null} null: there is none */
    step(side) {
      const to = at + (side === 'undo' ? -1 : 1);
      if (!all[to]) return null;
      last = '';
      return all[at = to];
    },
    /** The browser took a step back or forth itself, to these words. @param {string} words
     * @param {'undo' | 'redo'} side @returns {boolean} whether they are known */
    found(words, side) {
      last = '';
      for (let i = at; all[i]; i += side === 'undo' ? -1 : 1) {
        if (wordsOf(all[i].runs) === words) { at = i; return true; }
      }
      return false;
    },
    /** The runs these words had, if they stood here before. @param {string} words @returns {Run[] | undefined} */
    runsOf: (words) => all.slice(0, at + 1).findLast(({ runs }) => wordsOf(runs) === words)?.runs,
    /** The last ones, the newest first: what is put back is nearest to one of them. */
    get recent() { return all.slice(Math.max(0, at - 2), at + 1).map(({ runs }) => runs).reverse(); },
    /** Others' words came in the place of these: nobody takes them back from in here. @param {State} next */
    renew(next) { [all, at, last] = [[next], 0, '']; },
  };
}
/** @typedef {ReturnType<typeof writtenSteps>} Steps */
