import { isProxy } from 'node:util/types';
import { validateSection } from '../../src/model/place.js';

/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {import('../../src/model/types.js').Block} Block */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {typeof STRESS_CASES[number]} Mode */

export const STRESS_CASES = Object.freeze(/** @type {const} */ ([
  'text+40%', 'heading-3x', 'rtl', 'zoom-200%', 'missing-image',
]));

const SAMPLE = ' sample words for wrapping';
const RTL = 'هذه عينة عربية لاختبار التفاف النص';
const PARAGRAPHS = new Set(['paragraph', 'body', 'text', 'rich-text']);
const ACTIONS = new Set(['action', 'link', 'button']);
// A one-byte PNG payload gives the renderer an image element with a source that cannot decode.
const BROKEN_IMAGE = 'data:image/png;base64,AA==';

/** @param {unknown} value @returns {value is Data} */
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {string} message @returns {never} */
function invalid(message) {
  throw new TypeError(`Invalid stress section: ${message}`);
}

/** @param {object} source @returns {Generator<[string, unknown], void>} */
function* dataSlots(source) {
  const keys = Reflect.ownKeys(source);
  const list = Array.isArray(source);
  const size = list ? Object.getOwnPropertyDescriptor(source, 'length').value : keys.length;
  // Reject a huge sparse length before allocating or iterating by index.
  if (list && keys.length !== size + 1) invalid('expected a dense array');
  for (let i = 0; i < size; i++) {
    const key = list ? String(i) : keys[i];
    if (typeof key !== 'string') invalid('expected string keys');
    const slot = Object.getOwnPropertyDescriptor(source, key);
    if (!slot?.enumerable || !Object.hasOwn(slot, 'value')) invalid('expected enumerable own data properties');
    yield [key, slot.value];
  }
}

/** Detach plain data without calling input code or recursing on the JS stack. @param {unknown} input */
function snapshot(input) {
  /** @type {WeakMap<object, object>} */ const copies = new WeakMap();
  /** @type {{ target: object, slots: ReturnType<typeof dataSlots> }[]} */ const pending = [];

  /** @param {unknown} value @returns {unknown} */
  function copy(value) {
    if (value == null || ['string', 'number', 'boolean'].includes(typeof value)) return value;
    if (typeof value !== 'object' || isProxy(value)) invalid('expected plain data');
    const previous = copies.get(value);
    if (previous) {
      if (!Object.isFrozen(previous)) invalid('cyclic data');
      return previous;
    }
    const proto = Object.getPrototypeOf(value);
    const list = Array.isArray(value);
    if (list ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
      invalid('expected plain objects and arrays');
    }
    const target = list ? [] : Object.create(proto);
    copies.set(value, target);
    pending.push({ target, slots: dataSlots(value) });
    return target;
  }

  const result = copy(input);
  while (pending.length) {
    const { target, slots } = pending.at(-1);
    const slot = slots.next();
    if (slot.done === true) {
      Object.freeze(target);
      pending.pop();
    } else {
      const [key, value] = slot.value;
      Object.defineProperty(target, key, { value: copy(value), enumerable: true });
    }
  }
  return result;
}

/** @param {Mode} mode @param {string} text */
function stressText(mode, text) {
  if (!text) return text;
  if (mode === 'rtl') return RTL;
  if (mode === 'heading-3x') return `${text} ${text} ${text}`;
  return text + SAMPLE.repeat(Math.ceil(2 * text.length / (5 * SAMPLE.length)));
}

/** Rewrite strings and rich-text runs while retaining their document nodes and marks. @param {Mode} mode */
function textRewriter(mode) {
  /** @type {WeakMap<object, object>} */ const copies = new WeakMap();
  return (/** @type {unknown} */ input) => {
    /** @type {(() => void)[]} */ const pending = [];

    /** @param {unknown} value @returns {unknown} */
    function rewrite(value) {
      if (typeof value === 'string') return stressText(mode, value);
      if (value === null || typeof value !== 'object') return value;
      if (copies.has(value)) return copies.get(value);
      if (Array.isArray(value)) {
        const next = [];
        copies.set(value, next);
        pending.push(() => {
          for (const item of value) next.push(rewrite(item));
          Object.freeze(next);
        });
        return next;
      }
      const node = /** @type {Data} */ (value);
      if (node.type === 'text' && typeof node.text === 'string') {
        const next = Object.freeze({ ...node, text: stressText(mode, node.text) });
        copies.set(value, next);
        return next;
      }
      if (!Array.isArray(node.content)) return value;
      const next = { ...node };
      copies.set(value, next);
      pending.push(() => Object.freeze(Object.assign(next, { content: rewrite(node.content) })));
      return next;
    }

    const result = rewrite(input);
    for (const fill of pending) fill();
    return result;
  };
}

/** @param {Block} block @param {Mode} mode @param {ReturnType<typeof textRewriter>} rewrite */
function stressBlock(block, mode, rewrite) {
  const media = block.type === 'figure' || block.type === 'image';
  const heading = block.type === 'heading' || typeof block.heading === 'string';
  const next = { ...block };
  if (mode === 'missing-image') {
    if (!media) return block;
    let nestedSource = false;
    for (const key of ['child', 'content']) {
      const child = block[key];
      if (!record(child) || !(child.type === 'image' || Object.hasOwn(child, 'src'))) continue;
      next[key] = Object.freeze({ ...child, src: BROKEN_IMAGE });
      nestedSource = true;
    }
    if (!nestedSource || Object.hasOwn(block, 'src')) next.src = BROKEN_IMAGE;
    return Object.freeze(next);
  }

  const fields = [];
  if (heading && mode !== 'text+40%') {
    fields.push('heading', 'text', 'content');
    if ((block.heading ?? block.text ?? block.content) == null) fields.push('label');
  }
  if (mode !== 'heading-3x') {
    fields.push('caption');
    if (PARAGRAPHS.has(block.type) || ACTIONS.has(block.type)) fields.push('text', 'content', 'label');
    if (media) {
      fields.push('text');
      for (const key of ['child', 'content']) {
        const child = block[key];
        if (record(child) && Object.hasOwn(child, 'caption')) {
          next[key] = Object.freeze({ ...child, caption: rewrite(child.caption) });
        }
      }
    }
  }
  for (const key of new Set(fields)) {
    if (Object.hasOwn(block, key)) next[key] = rewrite(block[key]);
  }
  return Object.freeze(next);
}

/**
 * Make a frozen, detached Seam 1 section for one Seam 3 stress case.
 * Zoom's textScale also divides the measured viewport width for responsive layout in CSS units.
 * @param {unknown} section @param {unknown} mode
 */
export function buildStressSection(section, mode) {
  const name = STRESS_CASES.find((candidate) => candidate === mode);
  if (!name) throw new RangeError('Unknown stress case');

  const data = snapshot(section);
  if (!record(data) || typeof data.id !== 'string' || !Array.isArray(data.blocks)
    || !data.blocks.every((block) => record(block) && typeof block.id === 'string' && typeof block.type === 'string')) {
    invalid('expected a section with identified blocks');
  }
  const [finding] = validateSection(data);
  if (finding) invalid(`${finding.code} at ${finding.path}`);
  const base = /** @type {Section} */ (/** @type {unknown} */ (data));
  const stress = Object.freeze(name === 'zoom-200%' ? { mode: name, textScale: 2 } : { mode: name });
  let blocks = /** @type {readonly Readonly<Block>[]} */ (base.blocks);
  if (name !== 'zoom-200%') {
    const rewrite = textRewriter(name);
    blocks = Object.freeze(base.blocks.map((block) => stressBlock(block, name, rewrite)));
  }
  const direction = name === 'rtl' ? { dir: 'rtl' } : {};
  return Object.freeze({ ...base, ...direction, blocks, stress });
}

/** Generate the cases in STRESS_CASES order, each from the original section. @param {unknown} section */
export function buildStressSuite(section) {
  return Object.freeze(STRESS_CASES.map((mode) => buildStressSection(section, mode)));
}
