/** @typedef {import('./types.js').Finding} Finding */
/** @typedef {keyof typeof BLOCK_ROLES} BlockRole */
/** @typedef {'banner' | 'main' | 'navigation' | 'contentinfo'
 *   | 'complementary' | 'form' | 'region' | 'search'} Landmark */
/** @typedef {{ role: BlockRole, level?: number, alt?: string, decorative?: boolean }} SemanticBlock */
/** @typedef {{ documentLandmarks?: readonly Landmark[], requiredLandmarks?: readonly Landmark[] }} LandmarkOptions */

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
    tui: Object.freeze({ landmark, headingMarker: headingLevel === null ? null : '#', focusRole }),
  });
}

/**
 * Tier-1 defaults for the page-level semantic roles. Keep banner and contentinfo at document scope.
 * Mail uses the layout table for placement and the inner tag for semantics. Use native heading tags at the
 * authored level on Web and Mail. In TUI repeat the heading marker once per level. The hero owns its title.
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
  return typeof role === 'string' && Object.hasOwn(BLOCK_ROLES, role);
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
  let previous = 0;
  let sawH1 = false;
  for (const [index, block] of blocks.entries()) {
    if (block.role !== 'heading' && block.role !== 'hero') continue;
    const { level = BLOCK_ROLES[block.role].headingLevel } = block;
    const path = `blocks[${index}].level`;
    if (!Number.isInteger(level) || level < 1 || level > 6) {
      findings.push({ code: 'heading-level', path, message: 'Use a heading level from 1 to 6.' });
      continue;
    }
    if (level === 1) {
      if (sawH1) findings.push({ code: 'duplicate-h1', path, message: 'Use a single level-one heading.' });
      else if (previous) findings.push({ code: 'misplaced-h1', path, message: 'Put the level-one heading first.' });
      sawH1 = true;
    }
    if (previous && level > previous + 1) findings.push({
      code: 'heading-skip', path, message: `The heading jumps from level ${previous} to ${level}.`,
    });
    previous = level;
  }
  if (!sawH1) findings.push({ code: 'missing-h1', path: 'blocks', message: 'Include a primary level-one heading.' });
  return findings;
}

/**
 * Validate page landmarks from the block contract and the surrounding document. The document supplies the
 * main landmark by default. Callers can require extra landmarks or pass an empty required list for a fragment.
 * Validate media using its resolved alt text. Decorative media can omit alt or supply an empty string.
 * @param {readonly SemanticBlock[]} blocks @param {LandmarkOptions} [options] @returns {Finding[]}
 */
export function validateLandmarksAndMedia(blocks, { documentLandmarks = [], requiredLandmarks = ['main'] } = {}) {
  /** @type {Finding[]} */ const findings = [];
  const present = new Set(documentLandmarks);
  for (const [index, block] of blocks.entries()) {
    const landmark = isBlockRole(block.role) && BLOCK_ROLES[block.role].web.landmark;
    if (landmark) present.add(landmark);
    if (block.role !== 'media') continue;

    const { alt, decorative } = block;
    const path = `blocks[${index}]`;
    if (decorative !== undefined && typeof decorative !== 'boolean') {
      findings.push({ code: 'media-decorative', path: `${path}.decorative`, message: 'Use a boolean flag.' });
    } else if (decorative === true) {
      if (alt !== undefined && alt !== '') findings.push({
        code: 'decorative-alt', path: `${path}.alt`, message: 'Decorative media uses empty alt text.',
      });
    } else if (typeof alt !== 'string' || !/[^\s\p{Default_Ignorable_Code_Point}]/u.test(alt)) {
      findings.push({ code: 'missing-alt', path: `${path}.alt`, message: 'Supply alt text for this media.' });
    }
  }
  for (const landmark of new Set(requiredLandmarks)) {
    if (!present.has(landmark)) findings.push({
      code: 'missing-landmark', path: 'landmarks', message: `Include the ${landmark} landmark.`,
    });
  }
  return findings;
}

/** @param {unknown} order @param {string} path @param {Finding[]} findings */
function checkRoleOrder(order, path, findings) {
  if (!Array.isArray(order) || order.length === 0) {
    findings.push({ code: 'role-order', path, message: 'Supply a nonempty reading-order list of block roles.' });
    return;
  }
  for (let index = 0; index < order.length; index++) {
    if (!isBlockRole(order[index])) findings.push({
      code: 'unknown-role', path: `${path}[${index}]`, message: 'Use a canonical Tier-1 block role.',
    });
  }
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
  const path = `${surface}.roles`;
  checkRoleOrder(webRoles, 'web.roles', findings);
  checkRoleOrder(targetRoles, path, findings);
  if (findings.length) return findings;

  const length = Math.max(webRoles.length, targetRoles.length);
  for (let index = 0; index < length; index++) {
    const expected = webRoles[index];
    const actual = targetRoles[index];
    if (expected === actual) continue;
    const message = expected === undefined ? `Unexpected ${actual} role.`
      : actual === undefined ? `Missing ${expected} role.` : `Expected ${expected}, found ${actual}.`;
    findings.push({ code: 'role-order-mismatch', path: `${path}[${index}]`, message });
  }
  return findings;
}
