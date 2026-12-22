// A host may put what it has saved back in the editor: `editor.section = saved.section`. That is an answer to a save,
// not another page: the author's open text and newer steps stay (docs/TEXT-OWNER.md, rules 2 and 4). It is known by its
// content: it is the page as it is now, or as it was while the save was on its way.
import { sameData } from '../ops/collection-fields.js';

/** @typedef {{ section?: object | null, values?: object }} Page */
/** The fences that a server adds are no change of the page. @param {any} section */
function bare(section) {
  if (!section || typeof section !== 'object') return section;
  const { _rev, field_revs, ...rest } = section;
  return rest;
}

/** @param {() => Page} read the page as it is now */
export function saveAnswers(read) {
  /** The page as the save was given it, and after each step since. @type {Page[]} */ let given = [];
  let saving = false, loading = false, own = false, last = '';
  const saves = (/** @type {boolean} */ on) => {
    if (on && !saving) given = [read()];
    saving = on;
  };
  return {
    /** A save starts, or ends. */ saves,
    /** `draft-saving` as it stands: a "save", a "load" that puts another page in, or nothing. */
    says(/** @type {string | null} */ doing) {
      if ((doing ?? '') === last) return;
      last = doing ?? '';
      saves(doing === 'save');
      loading = doing === 'load';
      if (loading) given = [];
    },
    /** The author has taken a step. After the save, what comes later is no answer to it any more. */
    stepped() { given = saving ? [...given, read()] : []; },
    /** What the editor itself sets, as in a step, is no answer. @param {() => void} set */
    own(set) {
      own = true;
      try { set(); } finally { own = false; }
    },
    /** What is set is another page, also with the same words. @param {() => void} set */
    opens(set) { given = []; this.own(set); },
    /** @param {'section' | 'values'} name @param {any} value */
    has(name, value) {
      if (own || loading || !value) return false;
      const same = (/** @type {Page} */ page) => Boolean(page[name]) && sameData(bare(value), bare(page[name]));
      return same(read()) || given.some(same);
    },
  };
}
