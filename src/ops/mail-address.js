// Whether a header value is one bare mailbox address (local@domain), as mail-envelope.js accepts it.
// Every built-in it uses is taken at module load (Reflect apply, String indexOf and slice, RegExp exec), so a page
// that later replaces one cannot change which address passes. It builds no array and runs no iterator, so a planted
// Array member or index setter never runs either. A value that is not a string is no mailbox, and is refused before
// any of it is read, so no proxy trap, getter, split, valueOf or toString runs.
const apply = Reflect.apply;
const indexOf = String.prototype.indexOf, sliceText = String.prototype.slice, exec = RegExp.prototype.exec;

const LOCAL = /^[a-z\d!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-z\d!#$%&'*+\-/=?^_`{|}~]+)*$/i;
const DOMAIN_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;

/** Whether `text` matches `pattern`, through the exec taken at load. @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** Whether every dot-separated label of `domain` is a domain label; an empty label is none. @param {string} domain */
function labelsMatch(domain) {
  for (let from = 0; ;) {
    /** @type {number} */ const dot = apply(indexOf, domain, ['.', from]);
    /** @type {string} */ const label = apply(sliceText, domain, dot < 0 ? [from] : [from, dot]);
    if (!matches(DOMAIN_LABEL, label)) return false;
    if (dot < 0) return true;
    from = dot + 1;
  }
}

/** @param {unknown} value */
export function isMailbox(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  /** @type {number} */ const at = apply(indexOf, value, ['@']);
  if (at < 0) return false;
  /** @type {string} */ const local = apply(sliceText, value, [0, at]);
  /** @type {string} */ const domain = apply(sliceText, value, [at + 1]);
  return domain !== '' && apply(indexOf, domain, ['@']) < 0 && local.length <= 64
    && matches(LOCAL, local) && labelsMatch(domain);
}
