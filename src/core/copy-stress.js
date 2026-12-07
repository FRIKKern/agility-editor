import { selectFrame } from '../geometry/breakpoints.js';
import { computeSurfaceGrid } from '../geometry/surface-grid.js';
import { detectTextClipping } from '../geometry/text-fit.js';
import { fieldPath, isRecord, projectBlock, resolveBlockValue } from '../model/binding.js';
import { isPinned, validateSection } from '../model/place.js';
import { transformWebToTui } from '../ops/tui-transform.js';

/**
 * @typedef {import('../ops/tui-transform.js').WebSection} Section
 * @typedef {import('../model/binding.js').BindingBlock} Block
 * @typedef {import('../model/binding.js').DocValues} Values
 * @typedef {keyof typeof WIDTHS} Surface
 * @typedef {typeof CASES[number]} Case
 * @typedef {Surface | 'email'} Name
 * @typedef {{ doc?: Values, surfaces?: Name | readonly Name[] }} Options
 * @typedef {{ width: number, height: number | null }} Budget
 * @typedef {{ code: string, path: string, variant?: Case, surface?: Surface, width?: number, delta?: number }} Finding
 * @typedef {{ name: Case, doc: Values, findings: Finding[] }} Context
 */

const WIDTHS = { web: [360, 768, 1280], mail: [375, 600], tui: [80, 100, 160] };
const CASES = /** @type {const} */ (['text+40%', 'heading-3x', 'rtl', 'unbroken-tokens', 'missing', 'empty']);
const COPY = new Set(['heading', 'title', 'label', 'text', 'body', 'content', 'caption', 'attribution', 'alt']);
const NESTED = new Set([...COPY, 'blocks', 'child', 'slots', 'items', 'media', 'action']);
const MEDIA = new Set(['image', 'figure', 'media', 'video', 'audio', 'embed']);
const LINKS = new Set(['action', 'link', 'button']);
const ROW_HEIGHTS = new Map([['token:row.s', 32], ['token:row.m', 48], ['token:row.l', 64]]);
const GAPS = new Map([['token:gap.s', 8], ['token:gap.m', 16], ['token:gap.l', 24]]);
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const RTL = 'هذا نص عربي لاختبار اتجاه القراءة';
const LONG_COPY = `/${'pathsegment'.repeat(24)} ${'document_field_identifier_'.repeat(10)}`;
const record = (/** @type {unknown} */ value) => isRecord(value) ? value : {};
const readable = (/** @type {unknown} */ value) => typeof value === 'string'
  && /[^\s\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}]/u.test(value);
const media = (/** @type {Values} */ value) => MEDIA.has(String(value.type)) || record(value.binding).mode === 'media';
const missing = (/** @type {Case} */ name) => name === 'missing' || name === 'empty';

/** @param {string} text @param {Case} name @param {boolean} heading */
function stressText(text, name, heading) {
  if (!readable(text)) return text;
  if (name === 'rtl') return RTL;
  if (name === 'unbroken-tokens') return LONG_COPY;
  const factor = name === 'text+40%' ? 1.4 : name === 'heading-3x' && heading ? 3 : 1;
  if (factor === 1) return text;

  const graphemes = Array.from(GRAPHEMES.segment(text), ({ segment }) => segment);
  const extra = Math.ceil(graphemes.length * factor) - graphemes.length;
  const tail = extra === 1 ? graphemes[0] : [' ', ...graphemes, ' ', ...graphemes].slice(0, extra).join('');
  return text + tail;
}

/** @param {Block} block @param {Case | undefined} name @param {Values} doc
 * @returns {{ block: Block, value?: unknown }} */
function bindingProjection(block, name, doc) {
  const parts = fieldPath(block.binding?.field);
  if (!parts) return { block };
  const values = name === 'missing' ? {} : name === 'empty'
    ? /** @type {Values} */ (parts.reduceRight((child, key) => ({ [key]: child }), /** @type {unknown} */ ('')))
    : doc;
  const source = block.type === 'action' ? { ...block, type: 'button' } : block;
  return { block: { ...projectBlock(source, values), type: block.type }, value: resolveBlockValue(source, values) };
}

/** @param {unknown} value @param {Context} context @param {string} path
 * @param {{ heading?: boolean, copy?: boolean, mediaSlot?: boolean }} [flags] @returns {unknown} */
function stressContent(value, context, path, flags = {}) {
  const { name, doc, findings } = context;
  if (typeof value === 'string') return flags.copy ? stressText(value, name, flags.heading) : value;
  if (Array.isArray(value)) return value.map((item, index) => stressContent(item, context, `${path}[${index}]`, flags));
  if (!isRecord(value)) return value;

  const projected = isRecord(value.binding) && bindingProjection(/** @type {Block} */ (value), name, doc);
  const source = projected?.block ?? value;
  const result = { ...source };
  const image = media(source);
  const link = LINKS.has(String(source.type)) || record(source.binding).mode === 'link';
  const heading = flags.heading || source.type === 'heading' || typeof source.heading === 'string';
  for (const key of NESTED) {
    if (!Object.hasOwn(source, key)) continue;
    if (key === 'alt' && missing(name)) {
      if (name === 'empty') result.alt = '';
      else delete result.alt;
    } else {
      const asset = key === 'content' && (image || link);
      result[key] = stressContent(source[key], context, `${path}.${key}`, {
        heading, copy: COPY.has(key) && !asset, mediaSlot: image && (asset || key === 'child'),
      });
    }
  }
  if (missing(name)) {
    if (name === 'empty' && image) result.alt = '';
    if (image && !flags.mediaSlot) {
      findings.push({ code: mediaCopy(result) ? 'fallback-used' : 'missing-media-fallback', path });
    } else if (projected && !image) {
      const usable = readable(link ? projected.value : visibleCopy(projected.value));
      findings.push({ code: usable ? 'fallback-used' : 'missing-field-fallback', path: `${path}.binding` });
    }
  }
  return result;
}

/** @param {Readonly<Section>} section @param {{ doc?: Values }} [options] */
export function synthesizeCopyStressVariants(section, { doc = {} } = {}) {
  return CASES.map((name) => {
    const snapshot = structuredClone(section);
    /** @type {Finding[]} */ const findings = [];
    const blocks = /** @type {Block[]} */ (stressContent(snapshot.blocks, { name, doc, findings }, 'blocks'));
    return { name, direction: name === 'rtl' ? 'rtl' : 'ltr', section: { ...snapshot, blocks }, findings };
  });
}

/** @param {Values} value */
function mediaCopy(value) {
  const { child, content } = value;
  return [value.caption, record(child).caption, record(content).caption,
    value.alt, record(child).alt, record(content).alt, value.fallback].map(visibleCopy).find(readable) ?? '';
}

/** @param {unknown} value @returns {string} */
function visibleCopy(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(visibleCopy).join('');
  if (!isRecord(value)) return '';
  if (media(value)) return mediaCopy(value);
  if (LINKS.has(String(value.type))) return visibleCopy(value.label ?? value.text);
  if (Array.isArray(value.blocks)) return value.blocks.map(visibleCopy).filter(readable).join('\n');
  if (value.type === 'doc' && Array.isArray(value.content)) return value.content.map(visibleCopy).join('\n');
  const slots = record(value.slots);
  const parts = [value.title ?? slots.title, value.heading ?? value.text ?? value.body ?? value.content ?? slots.body,
    value.attribution, value.media ?? slots.media, value.action ?? slots.action];
  if (Array.isArray(value.items)) for (const item of value.items) parts.push(item);
  return parts.map(visibleCopy).filter(readable).join('\n') || visibleCopy(value.caption ?? value.label);
}

/** @param {Section} section @param {Surface} surface @param {number} width @returns {Budget[]} */
function budgets(section, surface, width) {
  if (surface === 'tui') return transformWebToTui(section, { cols: width }).nodes
    .map(({ area: [r0, c0, r1, c1] }) => ({ width: c1 - c0, height: r1 - r0 }));
  if (surface === 'mail') width = computeSurfaceGrid({ surface, width }).sheet.width;
  if (surface === 'mail' || !section.layout) return section.blocks.map(() => ({ width, height: null }));

  const { frames, grid } = section.layout;
  const preferred = selectFrame(width);
  const reference = Object.values(frames).find(({ ref }) => ref === true);
  const frame = Object.hasOwn(frames, preferred) ? frames[preferred] : reference;
  const pinned = isPinned(frame);
  const places = pinned ? frame.places : reference.places;
  const row = ROW_HEIGHTS.get(grid.row) ?? 48;
  const gap = GAPS.get(grid.gap) ?? 16;
  const track = Math.max(0, (width + gap) / frame.cols - gap);
  return section.blocks.map(({ id }) => {
    const area = places && Object.hasOwn(places, id) ? places[id].area : undefined;
    const rows = area ? area[2] - area[0] : 1;
    const span = pinned && area ? area[3] - area[1] : frame.cols;
    return { width: Math.min(width, span * track + (span - 1) * gap), height: rows * row + (rows - 1) * gap };
  });
}

/** @param {Section} section @returns {Finding[]} */
function inputFindings(section) {
  const { blocks } = section ?? {};
  if (section?.type !== 'section' || !readable(section.id) || !blocks?.length || !Array.isArray(blocks)
    || [...blocks].some((block) => !readable(block?.id) || !readable(block?.type))) {
    return [{ code: 'incomplete-section', path: 'blocks' }];
  }
  if (new Set(blocks.map(({ id }) => id)).size !== blocks.length)
    return [{ code: 'duplicate-block', path: 'blocks' }];
  return section.layout === undefined ? [] : validateSection(section);
}

/** @param {Options['surfaces']} requested @returns {Surface[]} */
function surfacesFor(requested) {
  const names = typeof requested === 'string' ? [requested] : requested ?? Object.keys(WIDTHS);
  const surfaces = [...new Set(names.map((name) => name === 'email' ? 'mail' : name))];
  if (!surfaces.length || surfaces.some((name) => !Object.hasOwn(WIDTHS, name))) {
    throw new RangeError('invalid surfaces');
  }
  return /** @type {Surface[]} */ (surfaces);
}

/**
 * Web uses minimum grid rows, Mail flows, and TUI keeps the original pane sizes.
 * Spill, clipping and missing fallback copy block preflight.
 * @param {Section} section @param {Options} [options]
 */
export function evaluateCopyStress(section, { doc = {}, surfaces } = {}) {
  const blockers = inputFindings(section);
  /** @type {Finding[]} */ const warnings = [];
  if (blockers.length) return { ok: false, variants: [], reports: [], blockers, warnings };
  const viewports = surfacesFor(surfaces).flatMap((surface) => WIDTHS[surface].map((width) => ({ surface, width })));
  const blocks = section.blocks.map((block) => bindingProjection(block, undefined, doc).block);
  const original = { ...section, blocks };
  const plans = viewports.map(({ surface, width }) => ({ surface, width, budgets: budgets(original, surface, width) }));
  const variants = synthesizeCopyStressVariants(section, { doc });
  const reports = variants.flatMap(({ name, section: { blocks }, findings: fallbacks }) => {
    return plans.map(({ surface, width, budgets: sizes }) => {
      const findings = [...fallbacks];
      const options = /** @type {const} */ ({ surface: surface === 'tui' ? 'tui' : 'web' });
      const measurements = blocks.map((block, index) => {
        const budget = sizes[index];
        const type = typeof block.heading === 'string' ? 'heading' : block.type;
        const rect = { width: budget.width, height: budget.height ?? Number.MAX_SAFE_INTEGER };
        const fit = detectTextClipping({ type, text: visibleCopy(block) }, rect, options);
        const unbrokenTokenSpill = fit.maxTokenWidth > budget.width;
        const path = `blocks[${index}]`;
        const add = (code, delta) => findings.push({ code, path, delta });
        if (unbrokenTokenSpill) add('unbroken-token-spill', fit.horizontalDelta);
        if (fit.verticalClipping) add('truncation', fit.verticalDelta);
        return { blockId: block.id, budget, ...fit, unbrokenTokenSpill };
      });
      const located = findings.map((finding) => ({ ...finding, variant: name, surface, width }));
      for (const finding of located) (finding.code === 'fallback-used' ? warnings : blockers).push(finding);
      const unit = surface === 'tui' ? 'cell' : 'px';
      return { variant: name, surface, width, unit, measurements, findings: located };
    });
  });
  return { ok: blockers.length === 0, variants, reports, blockers, warnings };
}
