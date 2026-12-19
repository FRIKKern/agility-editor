// Copy stress: each case lengthens, swaps or empties a section's copy, then measures it at every Tier-1 viewport.
// The section and the options are read once per call as own data (copy-stress-read.js): one reader serves the whole
// call, every variant is a fresh copy of what it read, and a getter, setter, proxy trap, callable or prototype member
// never runs. Built-ins are taken at load (copy-stress-own.js). Data the reader refuses is a TypeError.
import { detectTextClipping } from '../geometry/text-fit.js';
import { bindingProjection } from './copy-stress-bind.js';
import { append, bare, construct, indices, isList, isRecord, list, MAX_SAFE, named, num, own, owns, put, setLength }
  from './copy-stress-own.js';
import { budgets, inputFindings, surfacesFor, WIDTHS } from './copy-stress-plan.js';
import { DEPTH, reader } from './copy-stress-read.js';
import { COPY, LINKS, media, mediaCopy, missing, NESTED, readable, stressText, visibleCopy }
  from './copy-stress-text.js';

/**
 * @typedef {import('../ops/tui-transform.js').WebSection} Section
 * @typedef {import('../model/binding.js').BindingBlock} Block
 * @typedef {import('../model/binding.js').DocValues} Values
 * @typedef {import('./copy-stress-plan.js').Surface} Surface
 * @typedef {typeof CASES[number]} Case
 * @typedef {Surface | 'email'} Name
 * @typedef {{ doc?: Values, surfaces?: Name | readonly Name[] }} Options
 * @typedef {import('./copy-stress-plan.js').Finding} Finding
 * @typedef {{ name: Case | undefined, doc: Values, findings: Finding[], read: Reader }} Context
 * @typedef {import('./copy-stress-read.js').Reader} Reader
 */

const SavedTypeError = TypeError;
// How deep stressed data may sit, bound values projected into it included: each projection can nest a doc value read
// at most DEPTH deep below a block read at most DEPTH deep, so a binding that keeps binding itself is refused here.
const STRESS_DEPTH = 2 * DEPTH;
const CASES = /** @type {const} */ (['text+40%', 'heading-3x', 'rtl', 'unbroken-tokens', 'missing', 'empty']);

/** @typedef {{ heading: boolean | undefined, copy: boolean, mediaSlot: boolean }} Flags */
/** @param {boolean | undefined} heading @param {boolean} copy @param {boolean} mediaSlot @returns {Flags} */
function flagsOf(heading, copy, mediaSlot) {
  const flags = /** @type {Flags} */ (bare());
  flags.heading = heading;
  flags.copy = copy;
  flags.mediaSlot = mediaSlot;
  return flags;
}
const NO_FLAGS = flagsOf(undefined, false, false);

/** @param {unknown} value @param {Context} context @param {string} path @param {Flags} flags @param {number} depth
 * @returns {unknown} */
function stressContent(value, context, path, flags, depth) {
  const { name, doc, findings, read } = context;
  if (depth > STRESS_DEPTH) read.refuse(path, `expected stressed data at most ${STRESS_DEPTH} deep`);
  if (typeof value === 'string') {
    return flags.copy ? stressText(value, name, flags.heading, read.charge, path) : value;
  }
  if (isList(value)) {
    const out = list(), at = indices(value);
    read.charge(at.length + 1, path);
    for (let i = 0; i < at.length; i++) {
      put(out, at[i], stressContent(value[at[i]], context, `${path}[${at[i]}]`, flags, depth + 1));
    }
    setLength(out, value.length);
    return out;
  }
  if (!isRecord(value)) return value;

  const projected = isRecord(own(value, 'binding'))
    ? bindingProjection(/** @type {Block} */ (value), name, doc, read.charge, path) : undefined;
  const source = projected ? projected.block : value;
  /** @type {Record<string, unknown>} */ const result = { ...source };
  const type = own(source, 'type');
  const image = media(source);
  const link = named(LINKS, type) || own(own(source, 'binding'), 'mode') === 'link';
  const heading = flags.heading || type === 'heading' || typeof own(source, 'heading') === 'string';
  for (let i = 0; i < NESTED.length; i++) {
    const key = NESTED[i];
    if (!owns(source, key)) continue;
    if (key === 'alt' && missing(name)) {
      if (name === 'empty') put(result, 'alt', '');
      else delete result.alt;
    } else {
      const asset = key === 'content' && (image || link);
      put(result, key, stressContent(own(source, key), context, `${path}.${key}`,
        flagsOf(heading, named(COPY, key) && !asset, image && (asset || key === 'child')), depth + 1));
    }
  }
  if (missing(name)) {
    if (name === 'empty' && image) put(result, 'alt', '');
    if (image && !flags.mediaSlot) {
      append(findings, { code: mediaCopy(result, read.charge) ? 'fallback-used' : 'missing-media-fallback', path });
    } else if (projected && !image) {
      const usable = readable(link ? projected.value : visibleCopy(projected.value, read.charge));
      append(findings, { code: usable ? 'fallback-used' : 'missing-field-fallback', path: `${path}.binding` });
    }
  }
  return result;
}

/** The six cases, each on a fresh copy of the section `read` reads. @param {Reader} read @param {unknown} section
 * @param {Values} doc */
function variantsOf(read, section, doc) {
  const out = list();
  for (let i = 0; i < CASES.length; i++) {
    const name = CASES[i];
    const snapshot = read.read(section, 'section');
    if (!isRecord(snapshot)) throw construct(SavedTypeError, ['copy stress reads a section record']);
    /** @type {Finding[]} */ const findings = list();
    const context = /** @type {Context} */ (bare());
    context.name = name;
    context.doc = doc;
    context.findings = findings;
    context.read = read;
    const blocks = /** @type {Block[]} */ (stressContent(own(snapshot, 'blocks'), context, 'blocks', NO_FLAGS, 0));
    append(out, { name, direction: name === 'rtl' ? 'rtl' : 'ltr', section: { ...snapshot, blocks }, findings });
  }
  return out;
}

/** The doc and surfaces of `options`, read whole as own data; absent options are the defaults.
 * @param {Reader} read @param {unknown} options @returns {{ doc: Values, surfaces: unknown }} */
function optionsOf(read, options) {
  if (options === null) throw construct(SavedTypeError, ['copy stress options must not be null']);
  const copy = options === undefined ? undefined : read.read(options, 'options');
  const result = /** @type {{ doc: Values, surfaces: unknown }} */ (bare());
  const doc = own(copy, 'doc');
  result.doc = doc === undefined ? {} : /** @type {Values} */ (doc);
  result.surfaces = own(copy, 'surfaces');
  return result;
}

/** Runs `work` with one reader, turning its refusal into a TypeError. @template T
 * @param {(read: Reader) => T} work @returns {T} */
function withReader(work) {
  const read = reader();
  try {
    return work(read);
  } catch (error) {
    throw read.failure(error);
  }
}

/** @param {Readonly<Section>} section @param {{ doc?: Values }} [options] */
export function synthesizeCopyStressVariants(section, options) {
  return withReader((read) => variantsOf(read, section, optionsOf(read, options).doc));
}

/**
 * Web uses minimum grid rows, Mail flows, and TUI keeps the original pane sizes.
 * Spill, clipping and missing fallback copy block preflight.
 * @param {Section} section @param {Options} [options]
 */
export function evaluateCopyStress(section, options) {
  return withReader((read) => evaluate(read, section, options));
}

/** @param {Reader} read @param {unknown} input @param {unknown} options */
function evaluate(read, input, options) {
  const { doc, surfaces } = optionsOf(read, options);
  const section = /** @type {Section} */ (read.read(input, 'section'));
  const blockers = inputFindings(section);
  /** @type {Finding[]} */ const warnings = list();
  if (blockers.length) return { ok: false, variants: [], reports: [], blockers, warnings };
  const names = surfacesFor(surfaces), plans = list();
  const blocks = list(), sectionBlocks = /** @type {Block[]} */ (own(section, 'blocks'));
  for (let i = 0; i < sectionBlocks.length; i++) {
    append(blocks, bindingProjection(sectionBlocks[i], undefined, doc, read.charge, `blocks[${i}]`).block);
  }
  const original = { ...section, blocks };
  for (let s = 0; s < names.length; s++) {
    const surface = names[s], widths = WIDTHS[surface];
    for (let w = 0; w < widths.length; w++) {
      const width = widths[w];
      append(plans, { surface, width, budgets: budgets(original, surface, width) });
    }
  }
  const variants = variantsOf(read, input, doc), reports = list();
  for (let v = 0; v < variants.length; v++) {
    const { name, section: { blocks: stressed }, findings: fallbacks } = variants[v];
    for (let p = 0; p < plans.length; p++) {
      const { surface, width, budgets: sizes } = plans[p];
      const findings = list();
      for (let i = 0; i < fallbacks.length; i++) append(findings, fallbacks[i]);
      const options = /** @type {const} */ ({ surface: surface === 'tui' ? 'tui' : 'web' });
      const measurements = list();
      for (let index = 0; index < stressed.length; index++) {
        const block = stressed[index], budget = sizes[index];
        const type = typeof own(block, 'heading') === 'string' ? 'heading' : /** @type {string} */ (own(block, 'type'));
        const rect = { width: budget.width, height: budget.height ?? MAX_SAFE };
        const fit = detectTextClipping({ type, text: visibleCopy(block, read.charge) }, rect, options);
        const unbrokenTokenSpill = num(fit, 'maxTokenWidth') > budget.width;
        const path = `blocks[${index}]`;
        /** @param {string} code @param {string} delta */
        const add = (code, delta) => append(findings, { code, path, delta: own(fit, delta) });
        if (unbrokenTokenSpill) add('unbroken-token-spill', 'horizontalDelta');
        if (own(fit, 'verticalClipping')) add('truncation', 'verticalDelta');
        append(measurements, { blockId: own(block, 'id'), budget, ...fit, unbrokenTokenSpill });
      }
      const located = list();
      for (let i = 0; i < findings.length; i++) {
        const finding = { ...findings[i], variant: name, surface, width };
        append(located, finding);
        append(finding.code === 'fallback-used' ? warnings : blockers, finding);
      }
      const unit = surface === 'tui' ? 'cell' : 'px';
      append(reports, { variant: name, surface, width, unit, measurements, findings: located });
    }
  }
  return { ok: blockers.length === 0, variants, reports, blockers, warnings };
}
