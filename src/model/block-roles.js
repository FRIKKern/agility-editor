/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {keyof typeof BLOCK_ROLES} BlockRole */
/** @typedef {'banner' | 'main' | 'navigation' | 'contentinfo'
 *   | 'complementary' | 'form' | 'region' | 'search'} Landmark */
/** @typedef {{ role: BlockRole, level?: number, alt?: string, decorative?: boolean }} SemanticBlock */
/** @typedef {{ documentLandmarks?: readonly Landmark[], requiredLandmarks?: readonly Landmark[] }} LandmarkOptions */
/** @typedef {(target: unknown, key: string | number) => unknown} Read */

// Inputs are read as own data, each (object, key) described once per call, with built-ins taken at load: no getter
// or prototype member runs or answers, and a hostile or revoked proxy is no data and throws nothing.
const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isInteger = Number.isInteger, create = Object.create;
const assign = Object.assign, regExpExec = RegExp.prototype.exec;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const MAX_LENGTH = 65535;
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}]/u;

/** Defines plain data: no prototype setter runs. @param {object} target @param {string | number} key
 * @param {unknown} value */
function put(target, key, value) {
  define(target, key, assign(create(null), { value, writable: true, enumerable: true, configurable: true }));
}

/** @param {Finding[]} findings @param {Finding} finding */
const add = (findings, finding) => put(findings, findings.length, finding);

/** A per-call reader: an accessor, an inherited or hidden key (but a list's length) or a throw reads undefined.
 * @returns {Read} */
function reader() {
  const seen = new SavedMap();
  return (target, key) => {
    if (target === null || typeof target !== 'object') return undefined;
    let slots = apply(mapGet, seen, [target]);
    if (slots === undefined) apply(mapSet, seen, [target, slots = new SavedMap()]);
    if (apply(mapHas, slots, [key])) return apply(mapGet, slots, [key]);
    let value;
    try {
      const field = describe(target, key);
      if (field && hasOwn(field, 'value') && (field.enumerable || key === 'length')) value = field.value;
    } catch { /* no data */ }
    apply(mapSet, slots, [key, value]);
    return value;
  };
}

/** An array's own places, a hole as undefined; null for no array or a length past MAX_LENGTH.
 * @param {Read} read @param {unknown} value @returns {unknown[] | null} */
function listOf(read, value) {
  let list = false;
  try { list = isArray(value); } catch { /* revoked */ }
  if (!list) return null;
  const length = /** @type {number} */ (read(value, 'length'));
  if (!isInteger(length) || length < 0 || length > MAX_LENGTH) return null;
  /** @type {unknown[]} */ const items = [];
  for (let index = 0; index < length; index++) put(items, index, read(value, index));
  return items;
}

const MAIL_LAYOUT = Object.freeze({ tag: 'table', role: 'presentation', rowTag: 'tr', cellTag: 'td' });

/** @param {string} tag @param {string} ariaRole
 * @param {{ emailTag?: string, emailRole?: string, landmark?: Landmark,
 *   headingLevel?: number, focusRole?: 'pane' | 'link' | null }} [options]
 */
function contract(tag, ariaRole, {
  emailTag = tag, emailRole = ariaRole, landmark = null, headingLevel = null, focusRole = 'pane',
} = {}) {
  return Object.freeze({
    headingLevel,
    web: Object.freeze({ tag, ariaRole, landmark }),
    mail: Object.freeze({ layout: MAIL_LAYOUT, tag: emailTag, semanticRole: emailRole, landmark }),
    tui: Object.freeze({ landmark, focusRole }),
  });
}

/**
 * Tier-1 defaults for the page-level semantic roles. Keep banner and contentinfo at document scope.
 * Mail uses the layout table for placement and the inner tag for semantics. Use native heading tags at the
 * authored level on Web and Mail. TUI underlines each heading level with its own mark: ═ ─ ┄ · ~ ^ for 1 to 6.
 * The hero owns its title.
 * A decorative media block uses empty alt in HTML and supplies no TUI description.
 */
export const BLOCK_ROLES = Object.freeze({
  hero: contract('header', 'banner', { emailTag: 'div', landmark: 'banner', headingLevel: 1 }),
  heading: contract('h2', 'heading', { headingLevel: 2 }),
  body: contract('p', 'paragraph'),
  quote: contract('blockquote', 'blockquote'),
  media: contract('figure', 'figure', { emailTag: 'img', emailRole: 'img' }),
  action: contract('a', 'link', { focusRole: 'link' }),
  summary: contract('p', 'paragraph'),
  footer: contract('footer', 'contentinfo', { emailTag: 'div', landmark: 'contentinfo' }),
  nav: contract('nav', 'navigation', { emailTag: 'div', landmark: 'navigation' }),
  divider: contract('hr', 'separator', { focusRole: null }),
  callout: contract('div', 'note'),
});

/** @param {unknown} role @returns {role is BlockRole} */
function isBlockRole(role) {
  return typeof role === 'string' && hasOwn(BLOCK_ROLES, role);
}

/** @param {string} surface */
const canonicalSurface = (surface) => surface === 'email' ? 'mail' : surface;

/** Get the surface defaults for a canonical role. @param {string} role @param {string} surface */
export function getBlockRoleMapping(role, surface) {
  const key = canonicalSurface(surface);
  if (isBlockRole(role) && (key === 'web' || key === 'mail' || key === 'tui')) return BLOCK_ROLES[role][key];
}

/**
 * Validate the outline in reading order. Allow peers and returns to shallower levels. The first heading
 * must be the only level-one heading. An invalid level leaves the previous valid level in effect.
 * @param {readonly SemanticBlock[]} blocks @returns {Finding[]}
 */
export function validateHeadingLevels(blocks) {
  /** @type {Finding[]} */ const findings = [];
  const read = reader(), list = listOf(read, blocks) ?? [];
  let previous = 0;
  let sawH1 = false;
  for (let index = 0; index < list.length; index++) {
    const block = list[index], role = read(block, 'role');
    if (role !== 'heading' && role !== 'hero') continue;
    const given = read(block, 'level');
    const level = /** @type {number} */ (given === undefined ? BLOCK_ROLES[role].headingLevel : given);
    const path = `blocks[${index}].level`;
    if (!isInteger(level) || level < 1 || level > 6) {
      add(findings, { code: 'heading-level', path, message: 'Use a heading level from 1 to 6.' });
      continue;
    }
    if (level === 1) {
      if (sawH1) add(findings, { code: 'duplicate-h1', path, message: 'Use a single level-one heading.' });
      else if (previous) add(findings, { code: 'misplaced-h1', path, message: 'Put the level-one heading first.' });
      sawH1 = true;
    }
    if (previous && level > previous + 1) add(findings, {
      code: 'heading-skip', path, message: `The heading jumps from level ${previous} to ${level}.`,
    });
    previous = level;
  }
  if (!sawH1) add(findings, { code: 'missing-h1', path: 'blocks', message: 'Include a primary level-one heading.' });
  return findings;
}

/**
 * Validate page landmarks from the block contract and the surrounding document. The document supplies the
 * main landmark by default. Callers can require extra landmarks or pass an empty required list for a fragment.
 * Validate media using its resolved alt text. Decorative media can omit alt or supply an empty string.
 * A given landmark list that is no list names none; a required landmark that is no string is left out.
 * @param {readonly SemanticBlock[]} blocks @param {LandmarkOptions} [options] @returns {Finding[]}
 */
export function validateLandmarksAndMedia(blocks, options) {
  /** @type {Finding[]} */ const findings = [];
  const read = reader();
  /** @param {string} key @param {unknown[]} fallback */
  const landmarks = (key, fallback) => {
    const value = read(options, key);
    return value === undefined ? fallback : listOf(read, value) ?? [];
  };
  const present = new SavedMap();
  const documented = landmarks('documentLandmarks', []), required = landmarks('requiredLandmarks', ['main']);
  for (let index = 0; index < documented.length; index++) apply(mapSet, present, [documented[index], 1]);
  const list = listOf(read, blocks) ?? [];
  for (let index = 0; index < list.length; index++) {
    const block = list[index], role = read(block, 'role');
    const landmark = isBlockRole(role) && BLOCK_ROLES[role].web.landmark;
    if (landmark) apply(mapSet, present, [landmark, 1]);
    if (role !== 'media') continue;

    const alt = read(block, 'alt'), decorative = read(block, 'decorative');
    const path = `blocks[${index}]`;
    if (decorative !== undefined && typeof decorative !== 'boolean') {
      add(findings, { code: 'media-decorative', path: `${path}.decorative`, message: 'Use a boolean flag.' });
    } else if (decorative === true) {
      if (alt !== undefined && alt !== '') add(findings, {
        code: 'decorative-alt', path: `${path}.alt`, message: 'Decorative media uses empty alt text.',
      });
    } else if (typeof alt !== 'string' || apply(regExpExec, VISIBLE, [alt]) === null) {
      add(findings, { code: 'missing-alt', path: `${path}.alt`, message: 'Supply alt text for this media.' });
    }
  }
  const said = new SavedMap();
  for (let index = 0; index < required.length; index++) {
    const landmark = required[index];
    if (typeof landmark !== 'string' || apply(mapHas, said, [landmark])) continue;
    apply(mapSet, said, [landmark, 1]);
    if (!apply(mapHas, present, [landmark])) add(findings, {
      code: 'missing-landmark', path: 'landmarks', message: `Include the ${landmark} landmark.`,
    });
  }
  return findings;
}

/** The role list as own data; none, with a finding, when it is empty or no list. @param {Read} read
 * @param {unknown} order @param {string} path @param {Finding[]} findings @returns {unknown[]} */
function checkRoleOrder(read, order, path, findings) {
  const list = listOf(read, order);
  if (list === null || list.length === 0) {
    add(findings, { code: 'role-order', path, message: 'Supply a nonempty reading-order list of block roles.' });
    return [];
  }
  for (let index = 0; index < list.length; index++) {
    if (!isBlockRole(list[index])) add(findings, {
      code: 'unknown-role', path: `${path}[${index}]`, message: 'Use a canonical Tier-1 block role.',
    });
  }
  return list;
}

/**
 * Compare the canonical role sequences in Web reading order and one Tier-1 projection. Compare each
 * projection against Web. Email and Mail share the same mapping and finding paths.
 * @param {readonly string[]} webRoles @param {string} targetSurface
 * @param {readonly string[]} targetRoles @returns {Finding[]}
 */
export function validateReadingOrderRoleParity(webRoles, targetSurface, targetRoles) {
  const surface = canonicalSurface(targetSurface);
  if (surface !== 'mail' && surface !== 'tui') return [{
    code: 'role-surface', path: 'surface', message: 'Compare Web with Email or TUI.',
  }];

  /** @type {Finding[]} */ const findings = [];
  const path = `${surface}.roles`, read = reader();
  const web = checkRoleOrder(read, webRoles, 'web.roles', findings);
  const target = checkRoleOrder(read, targetRoles, path, findings);
  if (findings.length) return findings;

  const length = web.length > target.length ? web.length : target.length;
  for (let index = 0; index < length; index++) {
    const expected = index < web.length ? web[index] : undefined;
    const actual = index < target.length ? target[index] : undefined;
    if (expected === actual) continue;
    const message = expected === undefined ? `Unexpected ${actual} role.`
      : actual === undefined ? `Missing ${expected} role.` : `Expected ${expected}, found ${actual}.`;
    add(findings, { code: 'role-order-mismatch', path: `${path}[${index}]`, message });
  }
  return findings;
}
