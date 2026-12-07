import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BLOCK_ROLES, getBlockRoleMapping, validateHeadingLevels, validateLandmarksAndMedia, validateReadingOrderRoleParity,
} from './block-roles.js';

/** @typedef {import('./block-roles.js').BlockRole} BlockRole */
/** @typedef {import('./block-roles.js').SemanticBlock} SemanticBlock */

/** @type {[BlockRole, string, string, string, string, string | null, number | null, string | null][]} */
const mappings = [
  ['hero', 'header', 'banner', 'div', 'banner', 'banner', 1, 'pane'],
  ['heading', 'h2', 'heading', 'h2', 'heading', null, 2, 'pane'],
  ['body', 'p', 'paragraph', 'p', 'paragraph', null, null, 'pane'],
  ['quote', 'blockquote', 'blockquote', 'blockquote', 'blockquote', null, null, 'pane'],
  ['media', 'figure', 'figure', 'img', 'img', null, null, 'pane'],
  ['action', 'a', 'link', 'a', 'link', null, null, 'link'],
  ['summary', 'p', 'paragraph', 'p', 'paragraph', null, null, 'pane'],
  ['footer', 'footer', 'contentinfo', 'div', 'contentinfo', 'contentinfo', null, 'pane'],
  ['nav', 'nav', 'navigation', 'div', 'navigation', 'navigation', null, 'pane'],
  ['divider', 'hr', 'separator', 'hr', 'separator', null, null, null],
  ['callout', 'div', 'note', 'div', 'note', null, null, 'pane'],
];
const roles = Object.freeze(mappings.map(([role]) => role));

test('the contract lists the eleven canonical roles in order', () => {
  assert.deepEqual(Object.keys(BLOCK_ROLES), roles);
  assert.ok(Object.isFrozen(BLOCK_ROLES));
  assert.equal(getBlockRoleMapping('constructor', 'web'), undefined);
  assert.equal(getBlockRoleMapping('body', 'print'), undefined);
});

for (const [role, tag, ariaRole, emailTag, semanticRole, landmark, headingLevel, focusRole] of mappings) {
  test(`${role} maps to Web, Email and TUI`, () => {
    const web = getBlockRoleMapping(role, 'web');
    const mail = getBlockRoleMapping(role, 'email');
    const tui = getBlockRoleMapping(role, 'tui');
    const layout = { tag: 'table', role: 'presentation', rowTag: 'tr', cellTag: 'td' };
    assert.deepEqual(web, { tag, ariaRole, landmark });
    assert.deepEqual(mail, { layout, tag: emailTag, semanticRole, landmark });
    assert.equal(mail, getBlockRoleMapping(role, 'mail'));
    assert.deepEqual(tui, { landmark, headingMarker: headingLevel === null ? null : '#', focusRole });
    assert.equal(BLOCK_ROLES[role].headingLevel, headingLevel);
    for (const entry of [BLOCK_ROLES[role], web, mail, tui, BLOCK_ROLES[role].mail.layout]) {
      assert.ok(Object.isFrozen(entry));
    }
  });
}

/** @param {number} [level] @returns {SemanticBlock} */
const heading = (level) => ({ role: 'heading', level });

/** @param {import('./types.js').Finding[]} findings */
const locations = (findings) => findings.map(({ code, path }) => [code, path]);

test('accepts a primary heading, deeper levels, peers and a return to a shallower level', () => {
  assert.deepEqual(validateHeadingLevels([heading(1), heading(), heading(3), heading(3), heading(2)]), []);
  assert.deepEqual(validateHeadingLevels([{ role: 'hero' }, heading()]), []);
});

test('detects a skipped level through intervening non-heading blocks', () => {
  const findings = validateHeadingLevels([heading(1), { role: 'body' }, heading(3), heading(4)]);
  assert.deepEqual(locations(findings), [['heading-skip', 'blocks[2].level']]);
});

test('detects a duplicate h1 when the hero already supplies the primary heading', () => {
  const findings = validateHeadingLevels([{ role: 'hero' }, heading(), heading(1)]);
  assert.deepEqual(locations(findings), [['duplicate-h1', 'blocks[2].level']]);
});

test('requires a primary heading at the start of the outline', () => {
  assert.deepEqual(locations(validateHeadingLevels([heading()])), [['missing-h1', 'blocks']]);
  assert.deepEqual(locations(validateHeadingLevels([heading(), heading(1)])), [['misplaced-h1', 'blocks[1].level']]);
});

test('invalid heading levels leave the previous valid level in effect', () => {
  const findings = validateHeadingLevels([heading(1), heading(7), heading(2.5), heading(0), heading(3)]);
  assert.deepEqual(locations(findings), [
    ['heading-level', 'blocks[1].level'], ['heading-level', 'blocks[2].level'], ['heading-level', 'blocks[3].level'],
    ['heading-skip', 'blocks[4].level'],
  ]);
});

test('checks required landmarks against the document and its blocks', () => {
  const blocks = /** @type {const} */ ([{ role: 'hero' }, { role: 'nav' }, { role: 'footer' }]);
  assert.deepEqual(validateLandmarksAndMedia(blocks, {
    documentLandmarks: ['main'], requiredLandmarks: ['main', 'banner', 'navigation', 'contentinfo'],
  }), []);
  assert.deepEqual(locations(validateLandmarksAndMedia(blocks)), [['missing-landmark', 'landmarks']]);
  assert.deepEqual(validateLandmarksAndMedia(blocks.slice(0, 1), {
    documentLandmarks: ['main'], requiredLandmarks: ['main', 'navigation', 'contentinfo'],
  }).map(({ message }) => message), ['Include the navigation landmark.', 'Include the contentinfo landmark.']);
});

test('informative media requires alt text with visible content', () => {
  const options = /** @type {const} */ ({ documentLandmarks: ['main'] });
  const blocks = /** @type {const} */ ([
    { role: 'media' }, { role: 'media', alt: ' \u200b ' }, { role: 'media', alt: 'A trail through the hills' },
  ]);
  assert.deepEqual(locations(validateLandmarksAndMedia(blocks, options)), [
    ['missing-alt', 'blocks[0].alt'], ['missing-alt', 'blocks[1].alt'],
  ]);
});

test('decorative media accepts absent or empty alt and reports conflicting text', () => {
  const blocks = /** @type {const} */ ([
    { role: 'media', decorative: true }, { role: 'media', decorative: true, alt: '' },
    { role: 'media', decorative: true, alt: 'A trail through the hills' },
    { role: 'media', decorative: false },
  ]);
  assert.deepEqual(locations(validateLandmarksAndMedia(blocks, { requiredLandmarks: [] })), [
    ['decorative-alt', 'blocks[2].alt'], ['missing-alt', 'blocks[3].alt'],
  ]);
});

test('accepts parity for frozen role sequences on Email, Mail and TUI', () => {
  const projected = Object.freeze([...roles]);
  for (const surface of ['email', 'mail', 'tui']) {
    assert.deepEqual(validateReadingOrderRoleParity(roles, surface, projected), []);
  }
});

test('reports the same role order mismatch for either email alias', () => {
  const projected = Object.freeze([roles[1], roles[0], ...roles.slice(2)]);
  const expected = [
    { code: 'role-order-mismatch', path: 'mail.roles[0]', message: 'Expected hero, found heading.' },
    { code: 'role-order-mismatch', path: 'mail.roles[1]', message: 'Expected heading, found hero.' },
  ];
  assert.deepEqual(validateReadingOrderRoleParity(roles, 'email', projected), expected);
  assert.deepEqual(validateReadingOrderRoleParity(roles, 'mail', projected), expected);
  assert.deepEqual(projected.slice(0, 2), ['heading', 'hero']);
});

test('reports missing and added roles in TUI, including a repeated role', () => {
  assert.deepEqual(validateReadingOrderRoleParity(roles, 'tui', roles.slice(0, -1)), [
    { code: 'role-order-mismatch', path: 'tui.roles[10]', message: 'Missing callout role.' },
  ]);
  assert.deepEqual(validateReadingOrderRoleParity(roles, 'tui', [...roles, 'callout']), [
    { code: 'role-order-mismatch', path: 'tui.roles[11]', message: 'Unexpected callout role.' },
  ]);
});

test('parity requires nonempty canonical sequences and a Tier-1 target', () => {
  assert.deepEqual(locations(validateReadingOrderRoleParity([], 'email', ['constructor'])), [
    ['role-order', 'web.roles'], ['unknown-role', 'mail.roles[0]'],
  ]);
  assert.deepEqual(locations(validateReadingOrderRoleParity(roles, 'print', roles)), [['role-surface', 'surface']]);
});
