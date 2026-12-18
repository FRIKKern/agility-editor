// An image block's editor name. A block may be a proxy and run beside page code that replaced a prototype's member,
// so each field is read as own enumerable data, at most once per call, with statics and methods taken here, once.
import { hasText } from './block-words.js';
import { shortLabel, trimSpace } from './short-label.js';

const apply = Reflect.apply;
const isArray = Array.isArray;
const hasOwn = Object.hasOwn;
const getOwnEntry = Object.getOwnPropertyDescriptor;
const SavedMap = Map;
const mapGet = Map.prototype.get;
const mapHas = Map.prototype.has;
const mapSet = Map.prototype.set;

/** An object that is no list; a revoked proxy is none. @param {unknown} value @returns {value is object} */
function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !isArray(value);
  } catch {
    return false;
  }
}

/** A record's own enumerable data at `key`: a prototype, an accessor or a trap that throws supplies none.
 * @param {unknown} record @param {string} key */
function ownValue(record, key) {
  if (!isRecord(record)) return;
  try {
    const entry = getOwnEntry(record, key);
    return entry !== undefined && entry.enumerable === true && hasOwn(entry, 'value') ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A reader for one call: each record's key is read once, so a proxy met twice, as a block's child and its content,
 * cannot answer two ways. @returns {(record: unknown, key: string) => unknown} */
function onceReader() {
  const records = new SavedMap();
  return (record, key) => {
    if (!isRecord(record)) return;
    let fields = apply(mapGet, records, [record]);
    if (fields === undefined) {
      fields = new SavedMap();
      apply(mapSet, records, [record, fields]);
    }
    if (apply(mapHas, fields, [key])) return apply(mapGet, fields, [key]);
    const value = ownValue(record, key);
    apply(mapSet, fields, [key, value]);
    return value;
  };
}

/** Whether a block is a figure or an image, by its own `type`. @param {unknown} block */
export function isImageBlock(block) {
  const type = ownValue(block, 'type');
  return type === 'figure' || type === 'image';
}

/** The editor name of a figure, including the image slots used by earlier drafts. A block that is no record has no
 * words. @param {import('./binding.js').DocValues} block @param {string} fallback */
export function imageName(block, fallback) {
  const read = onceReader();
  const child = read(block, 'child'), content = read(block, 'content');
  const alt = read(block, 'alt') ?? read(content, 'alt') ?? read(child, 'alt');
  const label = read(block, 'label');
  if (hasText(label)) return shortLabel(trimSpace(label));
  if (hasText(alt)) return shortLabel(trimSpace(alt));
  const caption = read(block, 'caption') ?? read(block, 'text') ?? read(child, 'caption') ?? read(content, 'caption');
  if (hasText(caption)) return shortLabel(trimSpace(caption));
  const decorative = read(block, 'decorative');
  return fallback && (decorative === true || decorative === 'yes') ? 'Image (decorative)' : fallback;
}

/** The opening sentence shared by Email and the Proof. @param {string} label */
export function missingAltText(label) {
  return `${typeof label === 'string' && label ? `Image “${shortLabel(label)}”` : 'An image'} has no alt text`;
}
