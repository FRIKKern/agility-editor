import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLandmarkMap, verifyLandmarkParity } from './landmark-map.js';

/** @param {string} id @param {Record<string, unknown>} [data] */
const section = (id, data = {}) => ({ type: 'section', id, blocks: [], ...data });

/** @param {unknown} doc */
const plans = (doc) => ({ web: buildLandmarkMap(doc), email: buildLandmarkMap(doc, 'email'),
  tui: buildLandmarkMap(doc, 'tui') });

/** @template T @typedef {{ -readonly [K in keyof T]: Mutable<T[K]> }} Mutable */
/** @template T @param {T} value @returns {Mutable<T>} */
const editable = (value) => /** @type {Mutable<T>} */ (structuredClone(value));

/** @param {unknown} value @param {(item: object) => void} apply */
function visitTree(value, apply) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => visitTree(item, apply));
    apply(value);
  }
}

const assertFrozen = (value) => visitTree(value, (item) => assert.ok(Object.isFrozen(item)));

const fixture = () => ({ sections: [
  section('masthead', { role: 'banner' }),
  section('menu', { intent: { role: 'nav' }, title: 'Guide menu' }),
  section('trails', { role: 'main', blocks: [
    { type: 'heading', id: 'title', heading: 'Trail guide' },
    section('map', { role: 'region', blocks: [{ type: 'heading', id: 'map-title', text: 'Trail map' }] }),
  ] }),
  section('tips', { role: 'complementary' }),
  section('footer', { role: 'contentinfo' }),
] });

test('all surfaces preserve landmark topology', () => {
  const doc = fixture();
  visitTree(doc, Object.freeze);
  const maps = plans(doc);
  Object.values(maps).forEach(assertFrozen);
  const { web, email, tui } = maps;
  assert.deepEqual(web.landmarks, [
    { id: 'landmark-section-masthead', sectionId: 'masthead', parentId: null, role: 'banner', label: 'Banner' },
    { id: 'landmark-section-menu', sectionId: 'menu', parentId: null, role: 'navigation', label: 'Guide menu' },
    { id: 'landmark-section-trails', sectionId: 'trails', parentId: null, role: 'main', label: 'Trail guide' },
    { id: 'landmark-section-map', sectionId: 'map', parentId: 'landmark-section-trails',
      role: 'region', label: 'Trail map' },
    { id: 'landmark-section-tips', sectionId: 'tips', parentId: null, role: 'complementary', label: 'Complementary' },
    { id: 'landmark-section-footer', sectionId: 'footer', parentId: null, role: 'contentinfo', label: 'Footer' },
  ]);
  assert.deepEqual(email.landmarks, web.landmarks.map((entry) => ({ ...entry, tableRole: 'presentation' })));
  assert.deepEqual(tui.landmarks, web.landmarks);
  const skip = { label: 'Skip to main content', targetId: 'landmark-section-trails' };
  assert.deepEqual(tui.skipLinks, [skip]);
  assert.deepEqual(web.skipLinks, [{ ...skip, href: '#landmark-section-trails' }]);
  assert.deepEqual(email.skipLinks, web.skipLinks);
  const ids = web.landmarks.map(({ id }) => id);
  assert.deepEqual(tui.tabOrder, ids);
  assert.deepEqual(Object.values(tui.hotkeys), ids);
  assert.deepEqual(verifyLandmarkParity(maps), { ok: true, issues: [] });
  assert.deepEqual(plans(doc), maps);
});

test('mail and email tokens are interchangeable', () => {
  const doc = fixture();
  const { web, email, tui } = plans(doc);
  const mail = buildLandmarkMap(doc, 'mail');
  assert.deepEqual(mail, email);
  const legacy = { ...mail, surface: 'mail' };
  assert.equal(verifyLandmarkParity({ web, mail: legacy, tui }).ok, true);
  assert.equal(verifyLandmarkParity({ web, email: legacy, tui }).ok, true);
  assert.equal(verifyLandmarkParity({ web, email, mail: legacy, tui }).ok, true);
});

test('sibling labels handle case, whitespace, Unicode and authored suffixes', () => {
  const doc = { sections: [
    section('main', { role: 'main', blocks: [section('inside', { label: 'Café guide' })] }),
    section('routes', { label: '  Café\tguide  ' }),
    section('more', { label: 'CAFE\u0301 guide' }),
    section('authored', { label: 'Café guide (2)' }),
    section('first'),
    section('second'),
  ] };
  const maps = plans(doc);
  assert.deepEqual(maps.web.landmarks.map(({ label }) => label), [
    'Main content', 'Café guide', 'Café guide', 'CAFE\u0301 guide (3)', 'Café guide (2)', 'Region', 'Region (2)',
  ]);
  assert.equal(verifyLandmarkParity(maps).ok, true);
});

test('untyped sections and flat documents have a deterministic main', () => {
  const doc = { blocks: [section('intro', { role: 'header' }), section('body', { label: 'Region' }), section('tail')] };
  assert.deepEqual(buildLandmarkMap(doc).landmarks.map(({ role, label }) => [role, label]), [
    ['banner', 'Banner'], ['main', 'Region'], ['region', 'Region'],
  ]);
  assert.equal(buildLandmarkMap(section('only')).landmarks[0].label, 'Main content');
  const flat = plans({ blocks: [{ type: 'paragraph', id: 'intro', text: 'Trail guide' }] });
  assert.deepEqual(flat.web.landmarks, [
    { id: 'landmark-main', sectionId: null, parentId: null, role: 'main', label: 'Main content' },
  ]);
  assert.equal(verifyLandmarkParity(flat).ok, true);
});

test('TUI assigns nine shortcuts and every Tab stop', () => {
  const ids = ['main', 'trail/head', 'trail_2f_head', 'trail head', 'trail-head', '岐路', '7', '8', '9', '10', '11'];
  const doc = { sections: ids.map((id) => section(id)) };
  const maps = plans(doc);
  const { tabOrder, hotkeys } = maps.tui;
  assert.equal(new Set(tabOrder).size, ids.length);
  assert.ok(tabOrder.every((anchor) => /^[A-Za-z0-9_-]+$/.test(anchor)));
  assert.deepEqual(Object.keys(hotkeys), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  assert.deepEqual(Object.values(hotkeys), tabOrder.slice(0, 9));
  assert.equal(verifyLandmarkParity(maps).ok, true);
  const shorter = buildLandmarkMap({ sections: doc.sections.slice(1) });
  assert.equal(shorter.landmarks[0].id, tabOrder[1]);
});

test('missing or duplicate main fails', () => {
  const missing = plans(section('footer', { role: 'footer' }));
  const missingMain = verifyLandmarkParity(missing).issues.filter(({ code }) => code === 'main-count');
  assert.deepEqual(missingMain.map(({ path }) => path), ['web.landmarks', 'email.landmarks', 'tui.landmarks']);
  const duplicate = plans({ sections: [section('body', { role: 'main' }), section('other', { role: 'main' })] });
  assert.deepEqual(verifyLandmarkParity(duplicate).issues.map(({ code }) => code), Array(3).fill('main-count'));
});

test('duplicate sibling labels fail', () => {
  const maps = editable(plans({ sections: [section('main'), section('a'), section('b')] }));
  for (const map of Object.values(maps)) map.landmarks[2].label = ' REGION  ';
  visitTree(maps, Object.freeze);
  const result = verifyLandmarkParity(maps);
  assertFrozen(result);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code }) => code), Array(3).fill('region-label'));
});

test('verification catches bad skip targets and invalid Email table roles', () => {
  const maps = editable(plans(fixture()));
  maps.web.skipLinks[0].href = '#missing';
  maps.email.skipLinks[0].targetId = 'landmark-section-menu';
  delete maps.email.landmarks[0].tableRole;
  maps.tui.skipLinks[0].targetId = 'absent';
  visitTree(maps, Object.freeze);
  assert.deepEqual(verifyLandmarkParity(maps).issues.map(({ code, path }) => [code, path]), [
    ['skip-target', 'web.skipLinks[0]'], ['table-role', 'email.landmarks[0]'],
    ['skip-target', 'email.skipLinks[0]'], ['skip-target', 'tui.skipLinks[0]'],
  ]);
});

test('verification detects orphaned and misordered TUI targets', () => {
  const maps = editable(plans(fixture()));
  maps.tui.tabOrder.shift();
  maps.tui.tabOrder.push('absent');
  maps.tui.hotkeys['1'] = 'absent';
  maps.tui.hotkeys['2'] = 'landmark-section-masthead';
  assert.deepEqual(verifyLandmarkParity(maps).issues.map(({ code, path }) => [code, path]), [
    ['orphan-jump-anchor', 'tui.tabOrder'], ['orphan-jump-anchor', 'tui.hotkeys'],
    ['tab-order', 'tui.tabOrder'], ['hotkeys', 'tui.hotkeys'],
  ]);
});

test('locally valid projections can fail parity', () => {
  const maps = editable(plans(fixture()));
  maps.email.landmarks[3].parentId = null;
  const mail = editable(buildLandmarkMap({ sections: fixture().sections.reverse() }, 'mail'));
  mail.landmarks[0].role = 'complementary';
  assert.deepEqual(verifyLandmarkParity({ ...maps, mail }).issues.map(({ code, path }) => [code, path]), [
    ['landmark-parity', 'email.landmarks'], ['landmark-parity', 'mail.landmarks'],
  ]);
});

test('empty maps, invalid sections, duplicate IDs and missing parents fail', () => {
  assert.equal(verifyLandmarkParity({}).ok, false);
  assert.equal(verifyLandmarkParity(plans({ sections: [] })).ok, false);
  assert.throws(() => buildLandmarkMap({ blocks: [{}] }), /block type/);
  assert.throws(() => buildLandmarkMap({ sections: [section('same'), section('same')] }), /unique/);
  assert.throws(() => buildLandmarkMap(section('default', { blocks: {} })), /ordered/);
  assert.throws(() => buildLandmarkMap(section('default'), /** @type {never} */ ('paper')), RangeError);
  const maps = editable(plans(fixture()));
  maps.web.landmarks.push(maps.web.landmarks[0]);
  maps.email.landmarks[3].parentId = 'unknown';
  assert.deepEqual(verifyLandmarkParity(maps).issues.map(({ code }) => code),
    ['landmark-id', 'landmark-id', 'landmark-parity']);
});

/** @param {object} target @param {PropertyKey} key @param {() => void} check */
function testGetter(target, key, check) {
  const previous = Object.getOwnPropertyDescriptor(target, key);
  let calls = 0;
  Object.defineProperty(target, key, { get() { calls += 1; } });
  check();
  assert.equal(calls, 0);
  Object.defineProperty(target, key, previous);
}

test('the builder rejects accessors without invoking them', () => {
  const doc = fixture();
  const intent = Object.getOwnPropertyDescriptor(doc.sections[1], 'intent').value;
  for (const [target, key] of /** @type {const} */ ([
    [doc, 'sections'], [doc.sections, 0], [doc.sections[2], 'blocks'],
    [doc.sections[2].blocks[0], 'heading'], [intent, 'role'],
  ])) {
    testGetter(target, key, () => assert.throws(() => buildLandmarkMap(doc), /own data/));
  }
});

test('the verifier rejects accessors without invoking them', () => {
  const maps = editable(plans(fixture()));
  for (const [target, key] of /** @type {const} */ ([
    [maps, 'web'], [maps, 'tui'], [maps.email, 'surface'], [maps.web.landmarks, 0],
    [maps.email.landmarks[0], 'label'], [maps.web.skipLinks, 0], [maps.web.skipLinks[0], 'href'],
    [maps.tui.tabOrder, 0], [maps.tui.hotkeys, '1'],
  ])) {
    testGetter(target, key, () => assert.equal(verifyLandmarkParity(maps).ok, false));
  }
});

test('inherited input data is rejected', () => {
  const doc = fixture();
  const inheritedSlot = new Array(1);
  Object.setPrototypeOf(inheritedSlot, { 0: doc.sections[0] });
  assert.throws(() => buildLandmarkMap(Object.create(doc)), /own data/);
  assert.throws(() => buildLandmarkMap({ sections: inheritedSlot }), /own data/);
  const maps = editable(plans(doc));
  const inheritedMaps = Object.assign(Object.create({ web: maps.web, tui: maps.tui }), { email: maps.email });
  const paths = verifyLandmarkParity(inheritedMaps).issues.map(({ path }) => path);
  assert.ok(paths.includes('web.landmarks') && paths.includes('tui.landmarks'));
  maps.web.landmarks[0] = Object.create(maps.web.landmarks[0]);
  assert.ok(verifyLandmarkParity(maps).issues.some(({ path }) => path === 'web.landmarks[0]'));
});

test('null-prototype data is valid and root list ambiguity is rejected', () => {
  const root = Object.assign(Object.create(null), fixture());
  const maps = Object.assign(Object.create(null), plans(root));
  assert.equal(verifyLandmarkParity(maps).ok, true);
  assert.throws(() => buildLandmarkMap({ ...root, blocks: [] }), /one root/);
  assert.throws(() => buildLandmarkMap(section('root', { sections: [] })), /one root/);
});

test('an empty map still needs an array for Tab order', () => {
  const maps = plans({ sections: [] });
  const tui = { ...maps.tui, tabOrder: {} };
  const issue = verifyLandmarkParity({ ...maps, tui }).issues.find(({ code }) => code === 'tab-order');
  assert.equal(issue?.path, 'tui.tabOrder');
  assert.match(issue.message, /array/);
});
