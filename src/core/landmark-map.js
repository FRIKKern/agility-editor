import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {keyof typeof ROLE_NAMES} Role */
/** @typedef {{ id: string, sectionId: string | null, parentId: string | null, role: Role, label: string,
 *              tableRole?: 'presentation' }} Landmark */

const ROLE_NAMES = {
  banner: 'Banner', navigation: 'Navigation', main: 'Main content',
  complementary: 'Complementary', contentinfo: 'Footer', region: 'Region',
};
/** @type {Map<string, Role>} */
const ALIASES = new Map([
  ['header', 'banner'], ['nav', 'navigation'], ['aside', 'complementary'], ['footer', 'contentinfo'],
]);

/** @param {object} value @param {PropertyKey} key */
function dataDescriptor(value, key) {
  const desc = Object.getOwnPropertyDescriptor(value, key);
  return desc && Object.hasOwn(desc, 'value') ? desc : undefined;
}

/** Snapshot own data onto a null-prototype record. @param {unknown} value */
function dataRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return;
  /** @type {Record<PropertyKey, unknown>} */ const copy = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const desc = dataDescriptor(value, key);
    if (!desc) return;
    copy[key] = desc.value;
  }
  return copy;
}

/** Snapshot dense own array slots. @param {unknown} value */
function dataList(value) {
  if (!Array.isArray(value)) return;
  /** @type {unknown[]} */ const copy = [];
  const length = dataDescriptor(value, 'length')?.value;
  if (Reflect.ownKeys(value).length !== length + 1) return;
  for (let index = 0; index < length; index++) {
    const desc = dataDescriptor(value, index);
    if (!desc) return;
    copy.push(desc.value);
  }
  return copy;
}

/** @param {unknown} value */
function blocksOf(value) {
  const blocks = dataList(value)?.map(dataRecord);
  if (!blocks || blocks.includes(undefined)) throw new TypeError('Expected an ordered list of blocks with own data');
  return blocks;
}

/** @template T @param {T[]} list */
const freezeEntries = (list) => Object.freeze(list.map((item) => Object.freeze(item)));

/** @param {unknown} value */
const text = (value) => typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
/** @param {string} label */
const labelKey = (label) => text(label).toLowerCase().normalize('NFC');

/** @param {string} value @returns {value is Role} */
const isRole = (value) => Object.hasOwn(ROLE_NAMES, value);

/** Escape section IDs injectively. @param {string?} id */
function anchorId(id) {
  if (id === null) return 'landmark-main';
  return `landmark-section-${id.replace(/[^A-Za-z0-9-]/gu, (char) => `_${char.codePointAt(0).toString(16)}_`)}`;
}

/** @param {ReturnType<typeof blocksOf>} blocks */
const firstHeading = (blocks) => blocks.map(({ type, heading, text: body, content }) =>
  type === 'heading' ? text(heading ?? body ?? content) : '').find(Boolean) ?? '';

/** Reserve authored labels before adding sibling suffixes. @param {Landmark[]} list */
function nameRegions(list) {
  /** @type {Map<string | null, Landmark[]>} */ const siblings = new Map();
  for (const landmark of list) {
    if (landmark.role !== 'region') continue;
    if (!siblings.has(landmark.parentId)) siblings.set(landmark.parentId, []);
    siblings.get(landmark.parentId).push(landmark);
  }
  for (const group of siblings.values()) {
    const reserved = new Set(group.map(({ label }) => labelKey(label)));
    /** @type {Map<string, number>} */ const nextSuffix = new Map();
    for (const landmark of group) {
      const base = landmark.label;
      const key = labelKey(base);
      let suffix = nextSuffix.get(key);
      if (suffix !== undefined) {
        do { landmark.label = `${base} (${suffix++})`; } while (reserved.has(labelKey(landmark.label)));
        reserved.add(labelKey(landmark.label));
      }
      nextSuffix.set(key, suffix ?? 2);
    }
  }
}

/** @param {string[]} ids */
const hotkeysFor = (ids) => Object.fromEntries(ids.slice(0, 9).map((id, index) => [String(index + 1), id]));

/**
 * Plan ordered landmarks. Default main to the first root section without a role or the flat document root.
 * @param {unknown} doc @param {SurfaceInput} [surface]
 */
export function buildLandmarkMap(doc, surface = 'web') {
  const id = normalizeSurfaceId(surface);
  const root = dataRecord(doc);
  if (!root) throw new TypeError('Expected a document or section with own data');
  const hasSections = Object.hasOwn(root, 'sections');
  if (hasSections && Object.hasOwn(root, 'blocks')) throw new TypeError('Expected one root section or block list');
  /** @type {Landmark[]} */ const landmarks = [];
  const sectionIds = new Set();
  /** @type {Landmark | undefined} */ let implicitMain;
  /** @param {ReturnType<typeof blocksOf>} list @param {string | null} parentId @param {boolean} [sections] */
  function visit(list, parentId, sections = false) {
    for (const block of list) {
      const type = block.type ?? (sections ? 'section' : undefined);
      if (!text(type) || (sections && type !== 'section')) throw new TypeError('Unexpected block type');
      if (type !== 'section') continue;
      if (typeof block.id !== 'string' || !text(block.id) || sectionIds.has(block.id)) {
        throw new TypeError('Sections need unique IDs');
      }
      sectionIds.add(block.id);
      const intent = dataRecord(block.intent);
      if (block.intent != null && !intent) throw new TypeError('Expected author intent with own data');
      const declared = text(block.role) || text(intent?.role);
      const children = blocksOf(block.blocks);
      const role = isRole(declared) ? declared : ALIASES.get(declared) ?? 'region';
      const landmark = {
        id: anchorId(block.id), sectionId: block.id, parentId, role,
        label: text(block.label) || text(block.title) || firstHeading(children),
      };
      landmarks.push(landmark);
      if (parentId === null && !declared) implicitMain ??= landmark;
      visit(children, landmark.id);
    }
  }

  const blocks = root.type === 'section' ? [root] : blocksOf(hasSections ? root.sections : root.blocks);
  visit(blocks, null, hasSections);
  if (!landmarks.length && blocks.length) {
    landmarks.push({ id: anchorId(null), sectionId: null, parentId: null, role: 'main', label: '' });
  }
  if (implicitMain && !landmarks.some(({ role }) => role === 'main')) implicitMain.role = 'main';
  for (const landmark of landmarks) {
    landmark.label ||= ROLE_NAMES[landmark.role];
    if (id === 'email') landmark.tableRole = 'presentation';
  }
  nameRegions(landmarks);
  const targetId = landmarks.find(({ role }) => role === 'main')?.id;
  const skipLinks = targetId ? [{ label: 'Skip to main content', targetId,
    ...(id !== 'tui' && { href: `#${targetId}` }) }] : [];
  const tabOrder = landmarks.map((landmark) => landmark.id);
  return Object.freeze({ surface: id, landmarks: freezeEntries(landmarks), skipLinks: freezeEntries(skipLinks),
    ...(id === 'tui' && { tabOrder: Object.freeze(tabOrder), hotkeys: Object.freeze(hotkeysFor(tabOrder)) }) });
}

/** @param {unknown} value @param {Surface} surface
 * @param {(code: string, path: string, message: string) => void} report */
function auditMap(value, surface, report) {
  const map = dataRecord(value);
  const entries = dataList(map?.landmarks);
  if (!entries || !isTier1Surface(map?.surface) || normalizeSurfaceId(map.surface) !== surface) {
    report('landmark-map', 'landmarks', 'Invalid surface map');
    return;
  }
  /** @type {Map<string, Landmark>} */ const landmarks = new Map();
  /** @type {Map<string | null, Set<string>>} */ const regionNames = new Map();
  for (const [index, item] of entries.entries()) {
    const path = `landmarks[${index}]`;
    const { id, sectionId, parentId, role, label, tableRole } = dataRecord(item) ?? Object.create(null);
    if (typeof id !== 'string' || typeof role !== 'string' || !isRole(role) ||
        typeof label !== 'string' || !text(label) ||
        !(sectionId === null || typeof sectionId === 'string' && text(sectionId)) ||
        !(parentId === null || typeof parentId === 'string')) {
      report('landmark-shape', path, 'Invalid landmark fields');
      continue;
    }
    if (landmarks.has(id) || id !== anchorId(sectionId) || (parentId !== null && !landmarks.has(parentId))) {
      report('landmark-id', path, 'Invalid section anchor or parent');
      continue;
    }
    if (role === 'region') {
      if (!regionNames.has(parentId)) regionNames.set(parentId, new Set());
      const labels = regionNames.get(parentId);
      if (labels.has(labelKey(label))) report('region-label', path, 'Sibling regions need distinct labels');
      labels.add(labelKey(label));
    }
    if (surface === 'email' && tableRole !== 'presentation') report('table-role', path, 'Use a presentational table');
    landmarks.set(id, { id, sectionId, parentId, role, label });
  }

  const list = [...landmarks.values()];
  if (list.filter(({ role }) => role === 'main').length !== 1) report('main-count', 'landmarks', 'Use one main');
  const links = dataList(map.skipLinks);
  const link = links?.length === 1 ? dataRecord(links[0]) : undefined;
  if (links?.length !== 1) report('skip-link', 'skipLinks', 'Provide one skip link to main');
  else if (!text(link?.label) || typeof link?.targetId !== 'string' || landmarks.get(link.targetId)?.role !== 'main' ||
      (surface !== 'tui' && link.href !== `#${link.targetId}`)) {
    report('skip-target', 'skipLinks[0]', 'The skip link must resolve to main');
  }

  if (surface === 'tui') {
    const ids = [...landmarks.keys()];
    const order = dataList(map.tabOrder);
    const keys = dataRecord(map.hotkeys);
    const orphan = (id) => typeof id !== 'string' || !landmarks.has(id);
    if (order?.some(orphan)) report('orphan-jump-anchor', 'tabOrder', 'Use valid Tab targets');
    if (keys && Object.values(keys).some(orphan)) report('orphan-jump-anchor', 'hotkeys', 'Use valid hotkey targets');
    if (!order) report('tab-order', 'tabOrder', 'Provide an array of own Tab stops');
    else if (order.length !== ids.length || order.some((id, index) => id !== ids[index])) {
      report('tab-order', 'tabOrder', 'Visit every landmark in reading order');
    }
    const expected = Object.entries(hotkeysFor(ids));
    if (!keys || Reflect.ownKeys(keys).length !== expected.length || expected.some(([key, id]) => keys[key] !== id)) {
      report('hotkeys', 'hotkeys', 'Use numeric keys in reading order');
    }
  }
  return list;
}

/** Audit Web, Email (or mail), and TUI plans. @param {unknown} maps */
export function verifyLandmarkParity(maps) {
  /** @type {Finding[]} */ const issues = [];
  const input = dataRecord(maps) ?? Object.create(null);
  let web;
  const names = TIER1_SURFACE_IDS.flatMap((id) => id === 'email' && Object.hasOwn(input, 'mail')
    ? (Object.hasOwn(input, 'email') ? ['email', 'mail'] : ['mail']) : [id]);
  for (const name of names) {
    const landmarks = auditMap(input[name], normalizeSurfaceId(name), (code, path, message) => {
      issues.push({ code, path: `${name}.${path}`, message });
    });
    if (name === 'web') web = landmarks;
    else if (web && landmarks && (web.length !== landmarks.length || landmarks.some((entry, index) => {
      const base = web[index];
      return entry.id !== base.id || entry.parentId !== base.parentId || entry.role !== base.role ||
        entry.label !== base.label;
    }))) {
      issues.push({ code: 'landmark-parity', path: `${name}.landmarks`, message: 'Landmarks must agree with Web' });
    }
  }
  return Object.freeze({ ok: issues.length === 0, issues: freezeEntries(issues) });
}
