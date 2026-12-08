import { BLOCK_ROLES } from '../model/block-roles.js';
import { isDataRecord } from '../model/intent.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ value: unknown, path: string, sectioned: boolean, skip: boolean, leave?: boolean }} Visit */
/** @typedef {{ id: string | null, path: string }} Location */
/** @typedef {Location & { level: number, tag: string, text: string, children: Heading[] }} Heading */
/** @typedef {ReturnType<typeof collect>[number]} Entry */

const LANDMARKS = {
  banner: { tag: 'header', label: 'Header' },
  navigation: { tag: 'nav', label: 'Navigation' },
  main: { tag: 'main', label: 'Main content' },
  complementary: { tag: 'aside', label: 'Sidebar' },
  contentinfo: { tag: 'footer', label: 'Footer' },
};
/** @typedef {keyof typeof LANDMARKS} Landmark */
const ACTIONS = new Set(['action', 'cta', 'a', 'link', 'button', 'skip-link']);
const IMAGES = new Set(['media', 'figure', 'image', 'img']);

/** @param {object} value @param {string} key @returns {unknown} */
function own(value, key) {
  const property = Object.getOwnPropertyDescriptor(value, key);
  return property && Object.hasOwn(property, 'value') ? property.value : undefined;
}

/** @param {unknown} value @param {string} key */
function field(value, key) {
  return !Array.isArray(value) && isDataRecord(value) ? own(value, key) : undefined;
}

const string = (/** @type {unknown} */ value) => typeof value === 'string' ? value : '';
const text = (/** @type {unknown} */ value) => {
  const name = string(value).replace(/\s+/gu, ' ').trim();
  return /[^\s\p{Default_Ignorable_Code_Point}]/u.test(name) ? name : '';
};

/** @param {string} kind @returns {Landmark | undefined} */
function landmarkRole(kind) {
  if (Object.hasOwn(LANDMARKS, kind)) return /** @type {Landmark} */ (kind);
  if (Object.hasOwn(BLOCK_ROLES, kind)) return BLOCK_ROLES[kind].web.landmark ?? undefined;
  return /** @type {Landmark[]} */ (Object.keys(LANDMARKS)).find((role) => LANDMARKS[role].tag === kind);
}

/** @param {unknown} list @param {string} path @param {boolean} sectioned @param {boolean} [skip] */
function visits(list, path, sectioned, skip = false) {
  /** @type {Visit[]} */ const entries = [];
  if (!Array.isArray(list)) return entries;
  const length = own(list, 'length');
  if (typeof length !== 'number') return entries;
  for (const key of Object.getOwnPropertyNames(list)) {
    const index = Number(key);
    if (Number.isInteger(index) && index >= 0 && index < length && String(index) === key)
      entries.push({ value: own(list, key), path: `${path}[${index}]`, sectioned, skip });
  }
  return entries;
}

/** @param {unknown} input */
function collect(input) {
  const entries = [];
  const ancestors = new Set();
  /** @type {Visit[]} */
  const pending = Array.isArray(input) ? visits(input, 'blocks', false).reverse()
    : [{ value: input, path: '', sectioned: false, skip: false }];
  while (pending.length) {
    const visit = pending.pop();
    const { value, path, sectioned, skip } = visit;
    if (visit.leave) { ancestors.delete(value); continue; }
    if (Array.isArray(value) || !isDataRecord(value) || ancestors.has(value)) continue;
    const type = string(own(value, 'type'));
    const role = string(own(value, 'role'));
    const id = string(own(value, 'id'));
    let landmark = landmarkRole(string(own(value, 'landmark'))) ?? landmarkRole(role) ?? landmarkRole(type);
    if (sectioned && (landmark === 'banner' || landmark === 'contentinfo')) landmark = undefined;
    const skipLink = skip || type === 'skip-link' || role === 'skip-link' || own(value, 'skipLink') === true;
    entries.push({ value, path, id: id && !/[\t\n\f\r ]/.test(id) ? id : null, type, role, landmark, skipLink });
    ancestors.add(value);
    pending.push({ ...visit, leave: true });
    const nested = sectioned || type === 'article' || ['main', 'navigation', 'complementary'].includes(landmark);
    for (const key of ['skipLinks', 'sections', 'blocks']) {
      const children = visits(own(value, key), path ? `${path}.${key}` : key, nested, key === 'skipLinks');
      for (const child of children.reverse()) pending.push(child);
    }
  }
  return entries;
}

/** @param {Entry} entry */
function headingLevel({ value, role, type }) {
  const native = /^h([1-6])$/.exec(type) ?? /^h([1-6])$/.exec(role);
  if (native) return Number(native[1]);
  if (role === 'hero' || type === 'hero') return own(value, 'level') ?? BLOCK_ROLES.hero.headingLevel;
  if (role === 'heading' || type === 'heading') return own(value, 'level') ?? BLOCK_ROLES.heading.headingLevel;
}

/** @param {unknown} value @param {string[]} keys @returns {string | undefined} */
function firstString(value, keys) {
  for (const key of keys) {
    const candidate = field(value, key);
    if (typeof candidate === 'string') return candidate;
  }
}

const ariaLabel = (/** @type {unknown} */ value) => text(field(value, 'aria-label') ?? field(value, 'ariaLabel'));
const embeddedName = (/** @type {unknown} */ value) =>
  field(value, 'decorative') === true ? '' : ariaLabel(value) || text(field(value, 'alt'));

/** @param {unknown} value @param {boolean} image @param {boolean} heading */
function nativeName(value, image, heading = false) {
  const content = field(value, 'content');
  const child = field(value, 'child');
  if (image) return text(field(value, 'alt') ?? field(content, 'alt') ?? field(child, 'alt')) ||
    text(field(value, 'title'));
  const keys = heading ? ['heading', 'text', 'content', 'title', 'label'] : ['label', 'text', 'content', 'heading'];
  return text(firstString(value, keys) ?? firstString(content, keys)) ||
    embeddedName(child) || embeddedName(content) || text(field(value, 'title'));
}

/** @param {Entry} entry @param {string} [fallback] */
function localName(entry, fallback) {
  const { value, type, role } = entry;
  return ariaLabel(value) || (fallback ?? nativeName(value,
    IMAGES.has(type) || IMAGES.has(role), headingLevel(entry) !== undefined));
}

/** @param {Entry} entry @param {Map<string, Entry | null>} ids @param {string} [fallback] */
function accessibleName(entry, ids, fallback) {
  // A labelled-by target contributes its own text alternative without following another IDREF list.
  const refs = string(field(entry.value, 'aria-labelledby') ?? field(entry.value, 'ariaLabelledBy'));
  const names = [];
  for (const ref of new Set(refs.split(/[\t\n\f\r ]+/))) {
    const target = ids.get(ref);
    if (target) names.push(localName(target, target === entry ? fallback : undefined));
  }
  return names.filter(Boolean).join(' ') || localName(entry, fallback);
}

/** @param {unknown} value @param {Map<string, Entry | null>} ids */
function resolveSkipLink(value, ids) {
  const href = field(value, 'href');
  const target = string(field(value, 'target'));
  const link = string(href ?? (target && (target.startsWith('#') ? target : `#${target}`))).trim();
  const fragment = link.startsWith('#') ? link.slice(1) : '';
  let id = fragment;
  if (fragment && !ids.has(fragment)) {
    try { id = decodeURIComponent(fragment); } catch { id = ''; }
  }
  return { href: link, targetId: ids.get(id) ? id : null };
}

/** @param {string[]} labels */
function uniqueLabels(labels) {
  const reserved = new Set(labels.map((label) => label.toLowerCase()));
  const nextSuffix = new Map();
  return labels.map((label) => {
    const key = label.toLowerCase();
    let suffix = nextSuffix.get(key);
    if (suffix === undefined) {
      nextSuffix.set(key, 2);
      return label;
    }
    while (reserved.has(`${key} ${suffix}`)) suffix++;
    const unique = `${label} ${suffix}`;
    reserved.add(unique.toLowerCase());
    nextSuffix.set(key, suffix + 1);
    return unique;
  });
}

/** Freeze only projection data built here. @template T @param {T} value */
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** @param {unknown} input */
function inspect(input) {
  const entries = collect(input);
  /** @type {Map<string, Entry | null>} */ const ids = new Map();
  for (const entry of entries) if (entry.id) ids.set(entry.id, ids.has(entry.id) ? null : entry);
  /** @type {Finding[]} */ const findings = [];
  /** @type {Heading[]} */ const headings = [], parents = [];
  const regions = [], accessibleNames = [], skipLinks = [], landmarkIds = new Set();
  let mains = 0, previous = 1;
  for (const entry of entries) {
    const { value, id, path, type, role, landmark, skipLink } = entry;
    const location = { id, path };
    if (landmark) {
      const { tag, label } = LANDMARKS[landmark];
      const fallback = text(own(value, 'label')) || text(own(value, 'title'));
      regions.push({ ...location, tag, role: landmark, label: accessibleName(entry, ids, fallback) || label });
      if (landmark === 'main' && ++mains > 1)
        findings.push({ code: 'multiple-main', path, message: 'Use one main landmark.' });
      if (id && landmarkIds.has(id))
        findings.push({ code: 'duplicate-landmark-id', path: path ? `${path}.id` : 'id', message: 'Use a unique ID.' });
      if (id) landmarkIds.add(id);
    }
    const level = headingLevel(entry);
    if (level !== undefined) {
      const name = accessibleName(entry, ids);
      if (!name) findings.push({ code: 'empty-heading', path, message: 'Give the heading a name.' });
      if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6) {
        findings.push({ code: 'heading-level', path, message: 'Use a heading level from 1 to 6.' });
      } else {
        if (level > previous + 1) findings.push({
          code: 'heading-skip', path, message: `The heading jumps from level ${previous} to ${level}.`,
        });
        while (parents.length && parents.at(-1).level >= level) parents.pop();
        const heading = { ...location, level, tag: `h${level}`, text: name, children: [] };
        (parents.at(-1)?.children ?? headings).push(heading);
        parents.push(heading);
        previous = level;
      }
    }
    const interactive = skipLink || ACTIONS.has(type) || ACTIONS.has(role) || own(value, 'interactive') === true;
    const image = IMAGES.has(type) || IMAGES.has(role);
    const decorative = image && [value, own(value, 'content'), own(value, 'child')]
      .some((source) => field(source, 'decorative') === true);
    if (interactive || image) {
      const tag = image ? 'img' : type === 'button' || role === 'button' ? 'button' : 'a';
      const name = decorative && !interactive ? '' : accessibleName(entry, ids);
      accessibleNames.push({ ...location, tag, name, decorative });
      if (!name && (interactive || !decorative)) findings.push({
        code: interactive ? 'empty-accessible-name' : 'missing-alt', path,
        message: interactive ? 'Give this control an accessible name.' : 'Give this image an accessible name.',
      });
    }
    if (skipLink) {
      const link = resolveSkipLink(value, ids);
      skipLinks.push({ ...location, ...link });
      if (!link.targetId)
        findings.push({ code: 'broken-skip-link', path, message: 'Point the skip link to a unique ID on this page.' });
    }
  }
  if (!mains) findings.push({ code: 'missing-main', path: 'landmarks', message: 'Include a main landmark.' });
  const labels = uniqueLabels(regions.map(({ label }) => label));
  const landmarks = regions.map((region, index) => ({ ...region, label: labels[index] }));
  return { projection: { surface: 'web', landmarks, headings, accessibleNames, skipLinks }, findings };
}

/** Project a block list, section or page in reading order. Skip links use type 'skip-link' or skipLink: true.
 * @param {unknown} input */
export const projectWebSemantics = (input) => freeze(inspect(input).projection);

/** Report findings in reading order. @param {unknown} input */
export const auditWebSemantics = (input) => freeze(inspect(input).findings);
