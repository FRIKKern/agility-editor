// A holder may rebuild a child or infer its type before drawing it. The binding survives both.
// Keep values beside the reader's copies alone, so each child uses the usual field and URL checks.
const pages = new WeakMap(), { get, set } = WeakMap.prototype, apply = Reflect.apply;

/** @param {import('./binding.js').DocValues} [doc] */
export function readerValues(doc) {
  return {
    doc,
    /** @param {unknown} from @param {unknown} to @param {number} depth */
    binding(from, to, depth) {
      if (!to || typeof to !== 'object') return;
      const values = doc ?? apply(get, pages, [from]);
      if (!depth) this.doc = values;
      else if (values) apply(set, pages, [to, values]);
    },
  };
}
