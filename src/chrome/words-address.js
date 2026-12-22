// Whether the words an author has chosen link to an address that is written beside them.
import { completeAddress } from '../core/web-address.js';
import { safeActionUrl } from '../model/page-url.js';

/** The same address written another way: capitals in its name, or without the slash after it. @param {string} href */
const plain = (href) => { try { return new URL(href).href; } catch { return href; } };

/** True for an empty box too: then nothing is missing. With only the caret in the words, it is the words before it.
 * @param {import('../model/paragraph-runs.js').Run[]} runs @param {number} from @param {number} to
 * @param {string} written as the author wrote it, with or without https:// */
export function hasAddress(runs, from, to, written) {
  if (!written.trim()) return true;
  const href = safeActionUrl(completeAddress('href', written.trim()));
  let end = 0;
  const chosen = runs.filter(({ text }) => {
    const start = end;
    end += text.length;
    return start < to && (from < end || (from === to && from === end));
  });
  return Boolean(href) && chosen.length > 0 && chosen.every((run) => run.href && plain(run.href) === plain(href));
}
