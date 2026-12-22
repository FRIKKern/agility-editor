// The words mail shows of a value, or a refusal for content mail cannot carry.
// The value is read as own enumerable data, each (object, key) described once per call however often the object is
// met, with every built-in taken at module load: no getter, setter or prototype member runs or supplies words. A
// hostile or revoked proxy, a list whose own length is not 0 to 65,535, content nested past 64 levels and words or
// escaped text past 1,000,000 UTF-16 code units are refused.

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const freeze = Object.freeze, isArray = Array.isArray, isFinite = Number.isFinite, isInteger = Number.isInteger;
const SavedMap = Map, SavedString = String, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const mapHas = Map.prototype.has, toWellFormed = String.prototype.toWellFormed;
// Objects nested deeper than this are refused, so content inside itself cannot exhaust the stack.
export const MAX_DEPTH = 64;
// A longer list is refused, so a list's own length cannot make a loop run for ever.
const MAX_LENGTH = 65535;
// Longer words or escaped text are refused before they are joined, so shared content cannot double them past memory.
export const MAX_TEXT = 1_000_000;
// Map keys beside an object's property keys: whether it is a list, and that a trap threw.
const LIST = freeze({ __proto__: null }), HOSTILE = freeze({ __proto__: null });
// The same references as mail-markup.js `escape`, looked up in a record with no prototype.
const ENTITY = freeze({ __proto__: null, '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;',
  '\r': '&#13;' });

/** Content mail cannot carry. The renderer lists it per row and refuses the whole message. */
export class MailRenderRefusal extends TypeError {
  // Declared, so the code is the error's own key and no setter planted on a prototype runs.
  /** @type {string} */ code;
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** @param {string} code @param {string} message @returns {never} */
export function refuse(code, message) {
  throw new MailRenderRefusal(code, message);
}

/** Whether an inline node is a line break. @param {unknown} type */
export const isBreak = (type) => type === 'hardBreak' || type === 'hard_break' || type === 'break';

/** @returns {never} */
const notText = () => refuse('mail-text', 'expected plain text or text-bearing content');
/** @returns {never} */
const tooLong = () => refuse('mail-text', 'text longer than 1000000 characters');

/** A reader for one call. It gives an object's own enumerable data value at a key (a list's `length` too), or
 * undefined; a getter, setter or prototype member is no value. Each (object, key) is described once, and a trap
 * that throws is refused. @returns {(value: object, key: string | number | object) => unknown} */
function reader() {
  /** @type {Map<object, Map<unknown, unknown>>} */ const seen = new SavedMap();
  return (value, key) => {
    /** @type {Map<unknown, unknown> | undefined} */ let fields = apply(mapGet, seen, [value]);
    if (fields === undefined) apply(mapSet, seen, [value, fields = new SavedMap()]);
    /** @type {unknown} */ let found;
    if (apply(mapHas, fields, [key])) found = apply(mapGet, fields, [key]);
    else {
      try {
        if (key === LIST) found = isArray(value);
        else {
          const field = describe(value, /** @type {string | number} */ (key));
          const shown = field !== undefined && (field.enumerable === true || key === 'length');
          if (shown && hasOwn(field, 'value')) found = field.value;
        }
      } catch {
        found = HOSTILE;
      }
      apply(mapSet, fields, [key, found]);
    }
    return found === HOSTILE ? refuse('mail-text', 'content mail cannot read') : found;
  };
}

/** @param {unknown} value @returns {string} */
export function plain(value) {
  const read = reader();
  /** @type {Map<object, Map<number, string>>} */ const done = new SavedMap();
  /** A list's places joined by `gap`, a hole read as no words. @param {object} list @param {number} depth
   * @param {string} gap @returns {string} */
  const join = (list, depth, gap) => {
    // Checked on the next line: an integer from 0 to MAX_LENGTH, whatever the list's own length says.
    const length = /** @type {number} */ (read(list, 'length'));
    if (!isInteger(length) || length < 0 || length > MAX_LENGTH) {
      return refuse('mail-text', 'expected a list of at most 65535 places');
    }
    let out = '';
    for (let i = 0; i < length; i += 1) {
      const piece = (i ? gap : '') + text(read(list, i), depth + 1);
      if (out.length + piece.length > MAX_TEXT) tooLong();
      out += piece;
    }
    return out;
  };
  // Set inside a paragraph, whose runs may keep their words in `value` or `children`, as PortableDoc stores them.
  let runs = false;
  /** A paragraph's part with neither text nor content; a part of another kind says nothing. @param {object} from
   * @param {number} depth @returns {string} */
  const run = (from, depth) => {
    const type = read(from, 'type'), own = read(from, 'value'), children = read(from, 'children');
    if (isBreak(type)) return '\n';
    if ((type === 'text' || type === 'code') && typeof own === 'string') return text(own, depth + 1);
    if (children !== null && typeof children === 'object' && read(children, LIST) === true) {
      return join(children, depth + 1, '');
    }
    return typeof type === 'string' ? '' : notText();
  };
  /** An object's words: a list's places, a record's blocks, else its text or content. @param {object} from
   * @param {number} depth @returns {string} */
  const words = (from, depth) => {
    if (read(from, LIST) === true) return join(from, depth, '');
    const blocks = read(from, 'blocks');
    if (blocks !== null && typeof blocks === 'object' && read(blocks, LIST) === true) {
      return join(blocks, depth + 1, '\n');
    }
    const own = read(from, 'text');
    if (own != null) return text(own, depth + 1);
    const other = read(from, 'content');
    if (own !== null && other === undefined) return runs ? run(from, depth) : notText();
    const outer = runs;
    runs ||= read(from, 'type') === 'paragraph';
    const inner = text(other, depth + 1);
    runs = outer;
    return inner;
  };
  /** Each object's words are worked out once per depth, so shared content is read and joined once.
   * @param {unknown} from @param {number} depth @returns {string} */
  const text = (from, depth) => {
    if (from == null) return '';
    if (typeof from === 'string') return from.length > MAX_TEXT ? tooLong() : from;
    if (typeof from === 'boolean' || isFinite(from)) return SavedString(from);
    if (typeof from !== 'object') return notText();
    if (depth >= MAX_DEPTH) return refuse('mail-text', 'content nested past 64 levels');
    let byDepth = apply(mapGet, done, [from]);
    if (byDepth === undefined) apply(mapSet, done, [from, byDepth = new SavedMap()]);
    let made = apply(mapGet, byDepth, [depth]);
    if (made === undefined) apply(mapSet, byDepth, [depth, made = words(from, depth)]);
    return made;
  };
  return text(value, 0);
}

/** `text` with markup characters written as references, one character at a time. @param {string} text */
export function escapeText(text, breaks = false) {
  const whole = apply(toWellFormed, text, []);
  let out = '';
  for (let i = 0; i < whole.length; i += 1) {
    const piece = breaks && whole[i] === '\n' ? '<br>' : ENTITY[whole[i]] ?? whole[i];
    if (out.length + piece.length > MAX_TEXT) tooLong();
    out += piece;
  }
  return out;
}

/** @param {unknown} value @param {string} [style] */
export const paragraph = (value, style = '', breaks = false) =>
  `<p${style} dir="auto">${escapeText(plain(value), breaks)}</p>`;
/** @param {unknown} value */
export const optionalParagraph = (value) => value == null ? '' : paragraph(value);
