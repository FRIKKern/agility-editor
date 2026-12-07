import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLandmarkMap, verifyLandmarkParity } from './landmark-map.js';

/** @param {string} id @param {Record<string, unknown>} [data] */
const section = (id, data = {}) => ({ type: 'section', id, blocks: [], ...data });

/** @param {unknown} doc */
const plans = (doc) => ({ web: buildLandmarkMap(doc), email: buildLandmarkMap(doc, 'email'),
  tui: buildLandmarkMap(doc, 'tui') });

/** @param {unknown} value */
function freezeTree(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeTree);
    Object.freeze(value);
  }
}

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

test('all surfaces preserve section IDs, roles, labels, nesting and authored order', () => {
  const doc = fixture();
  freezeTree(doc);
  const maps = plans(doc);
  freezeTree(maps);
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

test('mail and email tokens are interchangeable in the builder and verifier', () => {
  const doc = fixture();
  const { web, email, tui } = plans(doc);
  const mail = buildLandmarkMap(doc, 'mail');
  assert.deepEqual(mail, email);
  const legacy = { ...mail, surface: 'mail' };
  assert.equal(verifyLandmarkParity({ web, mail: legacy, tui }).ok, true);
  assert.equal(verifyLandmarkParity({ web, email: legacy, tui }).ok, true);
  assert.equal(verifyLandmarkParity({ web, email, mail: legacy, tui }).ok, true);
});

test('sibling labels disambiguate case, whitespace and Unicode while preserving authored suffixes', () => {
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

test('untyped sections and flat block documents have a deterministic main', () => {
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

test('TUI assigns nine numeric shortcuts and keeps later landmarks reachable with Tab', () => {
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

test('verification fails for missing or duplicate main on any surface', () => {
  const missing = plans(section('footer', { role: 'footer' }));
  const missingMain = verifyLandmarkParity(missing).issues.filter(({ code }) => code === 'main-count');
  assert.deepEqual(missingMain.map(({ path }) => path), ['web.landmarks', 'email.landmarks', 'tui.landmarks']);
  const duplicate = plans({ sections: [section('body', { role: 'main' }), section('other', { role: 'main' })] });
  assert.deepEqual(verifyLandmarkParity(duplicate).issues.map(({ code }) => code), Array(3).fill('main-count'));
});

test('verification catches duplicate region labels even when identical across all surfaces', () => {
  const maps = plans({ sections: [section('main'), section('a'), section('b')] });
  for (const map of Object.values(maps)) map.landmarks[2].label = ' REGION  ';
  freezeTree(maps);
  const result = verifyLandmarkParity(maps);
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map(({ code }) => code), Array(3).fill('region-label'));
});

test('verification catches a bad fragment, dangling skip links and non-presentational layout tables', () => {
  const maps = plans(fixture());
  maps.web.skipLinks[0].href = '#missing';
  maps.email.skipLinks[0].targetId = 'landmark-section-menu';
  delete maps.email.landmarks[0].tableRole;
  maps.tui.skipLinks[0].targetId = 'absent';
  freezeTree(maps);
  assert.deepEqual(verifyLandmarkParity(maps).issues.map(({ code, path }) => [code, path]), [
    ['skip-target', 'web.skipLinks[0]'], ['table-role', 'email.landmarks[0]'],
    ['skip-target', 'email.skipLinks[0]'], ['skip-target', 'tui.skipLinks[0]'],
  ]);
});

test('verification detects orphaned TUI stops, missing stops and incorrectly assigned hotkeys', () => {
  const maps = plans(fixture());
  maps.tui.tabOrder.shift();
  maps.tui.tabOrder.push('absent');
  maps.tui.hotkeys['1'] = 'absent';
  maps.tui.hotkeys['2'] = 'landmark-section-masthead';
  assert.deepEqual(verifyLandmarkParity(maps).issues.map(({ code }) => code),
    ['orphan-jump-anchor', 'tab-order', 'hotkeys']);
});

test('a locally valid projection with different roles, order, or parentage fails parity', () => {
  const maps = plans(fixture());
  maps.email.landmarks[3].parentId = null;
  const mail = buildLandmarkMap({ sections: fixture().sections.reverse() }, 'mail');
  mail.landmarks[0].role = 'complementary';
  assert.deepEqual(verifyLandmarkParity({ ...maps, mail }).issues.map(({ code, path }) => [code, path]), [
    ['landmark-parity', 'email.landmarks'], ['landmark-parity', 'mail.landmarks'],
  ]);
});

test('empty maps, invalid sections, duplicate IDs and unresolvable parents fail', () => {
  assert.equal(verifyLandmarkParity({}).ok, false);
  assert.equal(verifyLandmarkParity(plans({ sections: [] })).ok, false);
  assert.throws(() => buildLandmarkMap({ blocks: [{}] }), /block type/);
  assert.throws(() => buildLandmarkMap({ sections: [section('same'), section('same')] }), /unique/);
  assert.throws(() => buildLandmarkMap(section('default', { blocks: {} })), /ordered/);
  assert.throws(() => buildLandmarkMap(section('default'), /** @type {never} */ ('paper')), RangeError);
  const maps = plans(fixture());
  maps.web.landmarks.push(maps.web.landmarks[0]);
  maps.email.landmarks[3].parentId = 'unknown';
  assert.deepEqual(verifyLandmarkParity(maps).issues.map(({ code }) => code),
    ['landmark-id', 'landmark-id', 'landmark-parity']);
});
