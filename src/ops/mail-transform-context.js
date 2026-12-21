// The mail transform's context, read by the call's reader: `doc` and `schema` are each read once, as own data
// properties of the context, and then copied by that reader, so a getter never runs and an object the call already
// read is not touched again. mail-context.js then checks them as before.
import { bindingContext, refuse } from './mail-context.js';
import { describeOnce } from './mail-transform-budget.js';
import { readArg, readSoFar } from './mail-transform-read.js';

const apply = Reflect.apply, hasOwn = Object.hasOwn;

/** @typedef {import('./mail-transform-budget.js').Reader} Reader */

/** The context's own data `key`: from the memo when this call already read the context, else from its descriptor,
 * described at most once per call, so a candidate that is the context does not describe it again.
 * @param {Reader} reader @param {object} context @param {string} key */
function slot(reader, context, key) {
  const read = readSoFar(reader, context);
  if (read !== undefined) {
    for (let i = 0; !read.list && i < read.names.length; i++) if (read.names[i] === key) return read.values[i];
    return undefined;
  }
  /** @type {object} */ let entry;
  try {
    entry = describeOnce(reader, context, key);
  } catch (error) {
    if (error !== reader.unreadable) throw error;
    refuse('mail-data', 'context', 'expected a context that can be read');
  }
  if (!apply(hasOwn, undefined, [entry, 'enumerable'])) return undefined;
  if (!apply(hasOwn, undefined, [entry, 'value'])) {
    refuse('mail-data', 'context', 'expected doc and schema as data properties');
  }
  return /** @type {PropertyDescriptor} */ (entry).value;
}

/** The bound context: its `doc` and `schema` each read once, then copied by this reader and checked as
 * mail-context checks them. Null or no context is none; a function, a callable proxy too, is refused before a trap.
 * @param {Reader} reader @param {unknown} context */
export function readContext(reader, context) {
  if (typeof context === 'function') refuse('mail-data', 'context', 'expected a context that can be read');
  if (context === null || typeof context !== 'object') return bindingContext(null);
  const doc = slot(reader, context, 'doc'), schema = slot(reader, context, 'schema');
  return bindingContext({ __proto__: null, doc: doc === undefined ? undefined : readArg(reader, doc, 'doc'),
    schema: schema === undefined ? undefined : readArg(reader, schema, 'schema') });
}
