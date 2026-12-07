import { isRecord } from '../model/binding.js';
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
const ROLE_ALIASES = /** @type {const} */ ({ header: 'banner', nav: 'navigation', aside: 'complementary',
  footer: 'contentinfo' });

/** @param {unknown} value */
const text = (value) => typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
/** @param {string} label */
const labelKey = (label) => text(label).toLowerCase().normalize('NFC');

/** @param {string} value @returns {value is Role} */
const isRole = (value) => Object.hasOwn(ROLE_NAMES, value);

/** @param {string} role @returns {Role} */
function sectionRole(role) {
  if (isRole(role)) return role;
  return Object.hasOwn(ROLE_ALIASES, role) ? ROLE_ALIASES[role] : 'region';
}

/** The landmark namespace is reserved. Escape section IDs without collapsing distinct IDs. @param {string?} id */
function anchorId(id) {
  if (id === null) return 'landmark-main';
  return `landmark-section-${id.replace(/[^A-Za-z0-9-]/gu, (char) => `_${char.codePointAt(0).toString(16)}_`)}`;
}

/** @param {unknown} blocks */
function firstHeading(blocks) {
  if (!Array.isArray(blocks)) return '';
  for (const block of blocks) {
    if (!isRecord(block) || block.type !== 'heading') continue;
    const heading = text(block.heading ?? block.text ?? block.content);
    if (heading) return heading;
  }
  return '';
}

/** Reserve original labels before adding suffixes so an authored suffix keeps its meaning. @param {Landmark[]} list */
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
 * Plan landmarks in authored order for a section, a document with sections, or a document with blocks.
 * With no authored main, the first root section without a role is main. A flat document gets a document-level main.
 * Explicit role conflicts remain visible to the verifier. Labels use section label, title, then direct heading.
 * On Email, role belongs to the landmark wrapper and tableRole to its layout table. On TUI, tabOrder lists
 * all stops and hotkeys maps 1 through 9 to the first nine. Skip links target main on every surface.
 * @param {unknown} doc @param {SurfaceInput} [surface]
 */
export function buildLandmarkMap(doc, surface = 'web') {
  const id = normalizeSurfaceId(surface);
  if (!isRecord(doc)) throw new TypeError('Expected a Universal Block document or section');
  /** @type {Landmark[]} */ const landmarks = [];
  const sectionIds = new Set();
  /** @type {{ landmark: Landmark, authoredLabel: string } | undefined} */ let implicitMain;

  /** @param {unknown} list @param {string | null} parentId @param {boolean} [sections] */
  function visit(list, parentId, sections = false) {
    if (!Array.isArray(list)) throw new TypeError('Expected an ordered section or block list');
    for (const block of list) {
      if (!isRecord(block)) throw new TypeError('Expected a Universal Block');
      const type = block.type ?? (sections ? 'section' : undefined);
      if (!text(type) || (sections && type !== 'section')) throw new TypeError('Unexpected block type in this list');
      if (type !== 'section') continue;
      if (typeof block.id !== 'string' || !text(block.id) || sectionIds.has(block.id)) {
        throw new TypeError('Sections need unique, non-empty IDs');
      }
      sectionIds.add(block.id);
      const declared = text(block.role) || (isRecord(block.intent) && text(block.intent.role)) || '';
      const role = sectionRole(declared);
      const landmarkId = anchorId(block.id);
      const authoredLabel = text(block.label) || text(block.title) || firstHeading(block.blocks);
      const landmark = {
        id: landmarkId, sectionId: block.id, parentId, role, label: authoredLabel || ROLE_NAMES[role],
      };
      landmarks.push(landmark);
      if (parentId === null && !declared && !implicitMain) implicitMain = { landmark, authoredLabel };
      visit(block.blocks, landmarkId);
    }
  }

  if (doc.type === 'section') visit([doc], null, true);
  else if (Object.hasOwn(doc, 'sections')) visit(doc.sections, null, true);
  else {
    visit(doc.blocks, null);
    if (!landmarks.length && Array.isArray(doc.blocks) && doc.blocks.length) {
      landmarks.push({ id: anchorId(null), sectionId: null, parentId: null, role: 'main', label: ROLE_NAMES.main });
    }
  }
  if (implicitMain && !landmarks.some(({ role }) => role === 'main')) {
    implicitMain.landmark.role = 'main';
    implicitMain.landmark.label = implicitMain.authoredLabel || ROLE_NAMES.main;
  }
  nameRegions(landmarks);

  const targetId = landmarks.find(({ role }) => role === 'main')?.id;
  const skipLinks = targetId ? [{ label: 'Skip to main content', targetId,
    ...(id !== 'tui' && { href: `#${targetId}` }) }] : [];
  const tabOrder = landmarks.map((landmark) => landmark.id);
  if (id === 'email') for (const landmark of landmarks) landmark.tableRole = 'presentation';
  return { surface: id, landmarks, skipLinks, ...(id === 'tui' && { tabOrder, hotkeys: hotkeysFor(tabOrder) }) };
}

/** @param {unknown} value @param {Surface} surface
 * @param {(code: string, path: string, message: string) => void} report */
function auditMap(value, surface, report) {
  if (!isRecord(value) || !isTier1Surface(value.surface) || normalizeSurfaceId(value.surface) !== surface ||
      !Array.isArray(value.landmarks)) {
    report('landmark-map', 'landmarks', 'Provide a landmark map for this surface');
    return;
  }
  /** @type {Map<string, Landmark>} */ const landmarks = new Map();
  /** @type {Map<string | null, Set<string>>} */ const regionNames = new Map();
  for (const [index, entry] of value.landmarks.entries()) {
    const path = `landmarks[${index}]`;
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.role !== 'string' || !isRole(entry.role) ||
        typeof entry.label !== 'string' || !text(entry.label) ||
        !(entry.sectionId === null || (typeof entry.sectionId === 'string' && text(entry.sectionId))) ||
        !(entry.parentId === null || typeof entry.parentId === 'string')) {
      report('landmark-shape', path, 'Provide an ID, section, parent, role and non-empty label');
      continue;
    }
    const { id, sectionId, parentId, role, label } = /** @type {Landmark} */ (entry);
    if (landmarks.has(id) || id !== anchorId(sectionId) || (parentId !== null && !landmarks.has(parentId))) {
      report('landmark-id', path, 'Use a unique section anchor with an existing parent earlier in reading order');
      continue;
    }
    if (role === 'region') {
      if (!regionNames.has(parentId)) regionNames.set(parentId, new Set());
      const labels = regionNames.get(parentId);
      if (labels.has(labelKey(label))) report('region-label', path, 'Sibling regions need distinct labels');
      labels.add(labelKey(label));
    }
    if (surface === 'email' && entry.tableRole !== 'presentation') {
      report('table-role', path, 'Email layout tables need a presentation role and a landmark wrapper');
    }
    landmarks.set(id, { id, sectionId, parentId, role, label });
  }

  const mains = [...landmarks.values()].filter(({ role }) => role === 'main');
  if (mains.length !== 1) report('main-count', 'landmarks', 'Exactly one main landmark is required');
  const links = value.skipLinks;
  if (!Array.isArray(links) || links.length !== 1) {
    report('skip-link', 'skipLinks', 'Provide one skip link to main');
  } else {
    const [link] = links;
    if (!isRecord(link) || !text(link.label) || typeof link.targetId !== 'string' ||
        landmarks.get(link.targetId)?.role !== 'main' || (surface !== 'tui' && link.href !== `#${link.targetId}`)) {
      report('skip-target', 'skipLinks[0]', 'The skip link must resolve to the main landmark on this surface');
    }
  }

  if (surface === 'tui') {
    const ids = [...landmarks.keys()];
    const order = Array.isArray(value.tabOrder) ? [...value.tabOrder] : [];
    const keys = isRecord(value.hotkeys) ? value.hotkeys : {};
    if ([...order, ...Object.values(keys)].some((id) => !landmarks.has(id))) {
      report('orphan-jump-anchor', 'tabOrder', 'Each Tab stop and hotkey must resolve to a landmark');
    }
    if (order.length !== ids.length || order.some((id, index) => id !== ids[index])) {
      report('tab-order', 'tabOrder', 'Tab must visit every landmark once in reading order');
    }
    const expected = Object.entries(hotkeysFor(ids));
    if (Object.keys(keys).length !== expected.length ||
        expected.some(([key, id]) => !Object.hasOwn(keys, key) || keys[key] !== id)) {
      report('hotkeys', 'hotkeys', 'Assign keys 1 through 9 to the first nine landmarks in reading order');
    }
  }
  return [...landmarks.values()];
}

/** Audit Web, Email (also accepted under mail), and TUI plans without modifying them. @param {unknown} maps */
export function verifyLandmarkParity(maps) {
  /** @type {Finding[]} */ const issues = [];
  const input = isRecord(maps) ? maps : {};
  let web;
  for (const surface of TIER1_SURFACE_IDS) {
    const names = surface === 'email' && Object.hasOwn(input, 'mail') ?
      (Object.hasOwn(input, 'email') ? ['email', 'mail'] : ['mail']) : [surface];
    for (const name of names) {
      const landmarks = auditMap(input[name], surface, (code, path, message) => {
        issues.push({ code, path: `${name}.${path}`, message });
      });
      if (surface === 'web') web = landmarks;
      else if (web && landmarks && JSON.stringify(web) !== JSON.stringify(landmarks)) {
        issues.push({ code: 'landmark-parity', path: `${name}.landmarks`,
          message: 'Sections, roles, labels and reading order must agree with Web' });
      }
    }
  }
  return { ok: issues.length === 0, issues };
}
