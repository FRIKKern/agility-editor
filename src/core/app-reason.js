// What an app says when its own `accept` turns an edit down, for the author: "Closed until noon. Call Kari." Only an
// error the app itself threw or rejected with has such words. What a server answered, what the browser says when the
// network fails and what the editor says of a wrong answer are for whoever builds the app, and stay in the error event.

/** The app's own errors, and the details of the error events that tell about them. @type {WeakMap<object, string>} */
const reasons = new WeakMap();
/** About two lines. A longer one ends at a whole word. */
const MOST = 120;

/** @param {unknown} error @returns {string} */
function read(error) {
  if (Object.prototype.toString.call(error) !== '[object Error]') return '';
  const { name, message } = /** @type {Error} */ (error);
  // TypeError: Failed to fetch, AbortError and the like.
  if (typeof message !== 'string' || /^(Type|Range|Syntax|Reference|Eval|URI|Aggregate|Abort|Timeout|Network)Error$/
    .test(name)) return '';
  const words = message.replace(/\s+/g, ' ').trim();
  const cut = words.length > MOST ? `${words.slice(0, MOST).replace(/\s+\S*$/, '')}…` : words;
  return cut.replace(/\.$/, '');
}

/** Marks what `accept` threw or rejected with as the app's own. @template T @param {T} error @returns {T} */
export function fromApp(error) {
  const words = read(error);
  if (words) reasons.set(/** @type {any} */ (error), words);
  return error;
}

/** The app's words in `from`, an error or the detail of an error event, as plain text without its last full stop. ''
 * when it gave none. @param {unknown} from */
export const appReason = (from) => (from && typeof from === 'object' && reasons.get(from)) || '';

/** `words` as a sentence with one end. @param {string} words */
export const ended = (words) => /[.!?…]$/.test(words) ? words : `${words}.`;

/** Lets the detail made from `error` carry the same words. @template {object} T @param {unknown} error
 * @param {T} detail @returns {T} */
export function withReason(error, detail) {
  const words = appReason(error);
  if (words) reasons.set(detail, words);
  return detail;
}
