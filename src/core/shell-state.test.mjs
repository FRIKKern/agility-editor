import assert from 'node:assert/strict';
import test from 'node:test';
import { planShellSwitch, SHELL_PROFILES } from './shell-profile.js';
import {
  createShellState as createShell, getShellLayout as layoutOf, reduceShellState as reduce,
} from './shell-state.js';

/** @typedef {import('./shell-state.js').ShellAction} ShellAction */
/** @typedef {import('./shell-state.js').ShellState} ShellState */

/** @param {ShellState} state @param {ShellState['mode']} mode */
const setMode = (state, mode) => reduce(state, { type: 'set-mode', mode });
/** @param {ShellState} state @param {number} width */
const setWidth = (state, width) => reduce(state, { type: 'set-width', width });
/** @param {ShellState} state @param {ShellState['activeSurface']} surface */
const selectSurface = (state, surface) => reduce(state, { type: 'set-surface', surface });
/** @param {ShellState} state @param {ShellState['focusZone']} zone */
const focusOn = (state, zone) => reduce(state, { type: 'set-focus', zone });
/** @param {ShellState} state @param {ShellState['profileId']} profileId */
const setProfile = (state, profileId) => reduce(state, { type: 'set-profile', profileId });
/** @param {ShellState} state @param {keyof ShellState['collapsedPanels']} panel @param {boolean} collapsed */
const setCollapsed = (state, panel, collapsed) => reduce(state, { type: 'set-panel', panel, collapsed });

test('defaults open Web and the inspector', () => {
  const state = createShell();
  assert.deepEqual(state, {
    profileId: 'page-builder', mode: 'single-surface', activeSurface: 'web', width: null,
    collapsedPanels: { inspector: false, comparison: false, fields: false }, splitRatio: 0.5, focusZone: 'surface',
  });
  assert.deepEqual(layoutOf(state), {
    narrow: false, surfaceTabs: ['web', 'email', 'tui'], focusZones: ['surface-tabs', 'surface', 'inspector'],
    panel: { id: 'inspector', expanded: true, autoCollapsed: false }, split: null,
  });
});

test('all modes honor the active profile', () => {
  const modes = /** @type {const} */ (['single-surface', 'side-by-side-taste', 'field-drawer', 'compact-focus']);
  const expected = {
    'page-builder': ['inspector', 'comparison', 'fields', null],
    'email-composer': ['inspector', null, 'fields', null],
    'tui-workspace': ['inspector', null, 'fields', null],
    'word-doc': [null, null, null, null],
  };
  for (const profile of Object.values(SHELL_PROFILES)) {
    const state = createShell(profile.id, { width: 1280 });
    assert.equal(layoutOf(state).surfaceTabs, profile.previewTargets);
    assert.equal(state.activeSurface, profile.previewTargets[0]);
    const panels = modes.map((mode) => layoutOf(setMode(state, mode)).panel?.id ?? null);
    assert.deepEqual(panels, expected[profile.id], profile.id);
  }
});

test('panel preferences survive mode and profile changes', () => {
  const start = createShell();
  const closed = setCollapsed(start, 'inspector', true);
  assert.deepEqual(layoutOf(closed).panel, { id: 'inspector', expanded: false, autoCollapsed: false });
  const drawer = setMode(closed, 'field-drawer');
  assert.deepEqual(layoutOf(drawer).panel, { id: 'fields', expanded: true, autoCollapsed: false });
  const word = setProfile(drawer, 'word-doc');
  assert.equal(layoutOf(word).panel, null);
  const page = setProfile(word, 'page-builder');
  const single = setMode(page, 'single-surface');
  assert.deepEqual(single, closed);
  assert.deepEqual(setCollapsed(single, 'inspector', false), start);
});

test('the inspector folds below the breakpoint and reopens on widening', () => {
  const start = createShell('page-builder', { width: 768 });
  assert.equal(layoutOf(start).panel.expanded, true);
  const focused = focusOn(start, 'inspector');
  const narrow = setWidth(focused, 767.75);
  assert.equal(layoutOf(narrow).narrow, true);
  assert.deepEqual(layoutOf(narrow).panel, { id: 'inspector', expanded: false, autoCollapsed: true });
  assert.equal(narrow.focusZone, 'surface');
  assert.deepEqual(setWidth(narrow, 768), start);
});

test('manual changes at narrow widths take effect on widening', () => {
  const start = createShell('page-builder', { width: 0 });
  assert.equal(layoutOf(start).panel.autoCollapsed, true);
  const closed = setCollapsed(start, 'inspector', true);
  const wide = setWidth(closed, 1440);
  assert.deepEqual(layoutOf(wide).panel, { id: 'inspector', expanded: false, autoCollapsed: false });
  const opened = setCollapsed(setWidth(wide, 360), 'inspector', false);
  assert.equal(layoutOf(opened).panel.expanded, false);
  assert.equal(layoutOf(setWidth(opened, 1440)).panel.expanded, true);
});

test('the fields drawer can close and reopen at a narrow viewport', () => {
  const start = createShell('email-composer', { mode: 'field-drawer', width: 360 });
  assert.deepEqual(layoutOf(start).focusZones, ['surface', 'fields']);
  const focused = focusOn(start, 'fields');
  const closed = setCollapsed(focused, 'fields', true);
  assert.equal(closed.focusZone, 'surface');
  assert.deepEqual(layoutOf(closed).panel, { id: 'fields', expanded: false, autoCollapsed: false });
  assert.deepEqual(setCollapsed(closed, 'fields', false), start);
});

test('changing tabs updates both sides of the taste split', () => {
  const start = createShell('page-builder', { mode: 'side-by-side-taste' });
  assert.deepEqual(layoutOf(start).split, { primarySurface: 'web', comparisonSurface: 'email', ratio: 0.5 });
  const email = selectSurface(start, 'email');
  assert.deepEqual(layoutOf(email).split, { primarySurface: 'email', comparisonSurface: 'web', ratio: 0.5 });
  const tui = selectSurface(email, 'tui');
  assert.deepEqual(layoutOf(tui).split, { primarySurface: 'tui', comparisonSurface: 'web', ratio: 0.5 });
  assert.deepEqual(selectSurface(tui, 'web'), start);
});

test('split resizing clamps both edges', () => {
  const mode = 'side-by-side-taste';
  const start = createShell('page-builder', { mode, splitRatio: -0.5 });
  assert.equal(layoutOf(start).split.ratio, 0.2);
  const resized = reduce(start, { type: 'set-split-ratio', ratio: 0.625 });
  assert.equal(layoutOf(resized).split.ratio, 0.625);
  const capped = reduce(resized, { type: 'set-split-ratio', ratio: 2 });
  assert.equal(capped.splitRatio, 0.8);
  assert.equal(reduce(capped, { type: 'set-split-ratio', ratio: 1 }), capped);
  assert.deepEqual(reduce(capped, { type: 'set-split-ratio', ratio: 0 }), start);
});

test('hiding the split preserves its ratio and active tab', () => {
  const start = createShell('page-builder', { mode: 'side-by-side-taste', width: 1280, splitRatio: 0.6 });
  const email = selectSurface(start, 'email');
  const focused = selectSurface(focusOn(start, 'comparison'), 'email');
  assert.equal(focused.focusZone, 'comparison');
  const narrow = setWidth(focused, 320);
  assert.equal(narrow.activeSurface, 'email');
  assert.equal(narrow.focusZone, 'surface');
  assert.deepEqual(layoutOf(narrow).panel, { id: 'comparison', expanded: false, autoCollapsed: true });
  assert.equal(layoutOf(narrow).split, null);
  assert.equal(reduce(narrow, { type: 'set-split-ratio', ratio: 0.4 }), narrow);
  const wide = setWidth(narrow, 1280);
  assert.deepEqual(wide, email);
  const closed = setCollapsed(wide, 'comparison', true);
  assert.equal(layoutOf(closed).split, null);
  const taste = setMode(setMode(closed, 'compact-focus'), 'side-by-side-taste');
  assert.deepEqual(taste, closed);
  assert.deepEqual(setMode(focused, 'compact-focus'), setMode(email, 'compact-focus'));
  assert.deepEqual(setCollapsed(taste, 'comparison', false), email);
});

test('profile switches keep supported tabs or select the default', () => {
  const start = createShell('page-builder', { mode: 'side-by-side-taste', activeSurface: 'tui' });
  const plan = planShellSwitch({ blocks: [] }, 'page-builder', 'tui-workspace');
  const terminal = setProfile(focusOn(start, 'surface-tabs'), plan.to.id);
  assert.equal(terminal.activeSurface, 'tui');
  assert.equal(terminal.focusZone, 'surface');
  assert.equal(layoutOf(terminal).split, null);
  assert.equal(selectSurface(terminal, 'email'), terminal);
  const mail = setProfile(terminal, 'email-composer');
  assert.equal(mail.activeSurface, 'email');
  const page = setProfile(mail, 'page-builder');
  assert.equal(page.activeSurface, 'email');
  assert.equal(layoutOf(page).split.comparisonSurface, 'web');
});

test('focus cycles in both directions and skips collapsed panels', () => {
  const next = (state) => reduce(state, { type: 'cycle-focus' });
  const previous = (state) => reduce(state, { type: 'cycle-focus', direction: 'previous' });
  const start = createShell();
  const inspector = next(start);
  const tabs = next(inspector);
  assert.equal(inspector.focusZone, 'inspector');
  assert.equal(tabs.focusZone, 'surface-tabs');
  assert.deepEqual(next(tabs), start);
  assert.deepEqual(previous(start), tabs);
  assert.deepEqual(previous(tabs), inspector);
  assert.deepEqual(previous(inspector), start);
  const closed = setCollapsed(inspector, 'inspector', true);
  assert.equal(closed.focusZone, 'surface');
  assert.deepEqual(layoutOf(closed).focusZones, ['surface-tabs', 'surface']);
  const closedTabs = next(closed);
  assert.equal(closedTabs.focusZone, 'surface-tabs');
  assert.deepEqual(next(closedTabs), closed);
  const solo = createShell('word-doc');
  assert.equal(next(solo), solo);
  assert.equal(previous(solo), solo);
});

test('the reducer and layout projection leave inputs intact', () => {
  const start = createShell();
  const before = structuredClone(start);
  const action = Object.freeze(/** @type {const} */ ({ type: 'set-panel', panel: 'inspector', collapsed: true }));
  const next = reduce(start, action);
  assert.deepEqual(start, before);
  assert.deepEqual(next, reduce(start, action));
  assert.ok(Object.isFrozen(next));
  assert.ok(Object.isFrozen(next.collapsedPanels));
  const layout = layoutOf(start);
  layout.focusZones.length = 0;
  layout.panel.expanded = false;
  assert.deepEqual(layoutOf(start).focusZones, ['surface-tabs', 'surface', 'inspector']);
  assert.equal(layoutOf(start).panel.expanded, true);
  assert.ok(Object.isFrozen(layout.surfaceTabs));
});

test('invalid and repeated actions are no-ops', () => {
  const state = createShell('page-builder', { width: 768 });
  const actions = [
    null, undefined, {}, { type: 'unknown' },
    { type: 'set-mode', mode: 'single-surface' },
    { type: 'set-mode', mode: ['field-drawer'] },
    { type: 'set-profile', profileId: 'page-builder' }, { type: 'set-profile', profileId: 'constructor' },
    { type: 'set-surface', surface: 'web' }, { type: 'set-surface', surface: 'docx' },
    { type: 'set-panel', panel: 'fields', collapsed: true },
    { type: 'set-panel', panel: 'inspector', collapsed: 1 },
    { type: 'set-panel', panel: 'inspector', collapsed: false },
    { type: 'set-focus', zone: 'surface' }, { type: 'set-focus', zone: 'comparison' },
    { type: 'cycle-focus', direction: 0 }, { type: 'set-split-ratio', ratio: 0.4 },
    ...[768, NaN, Infinity, -1, null, '320'].map((width) => ({ type: 'set-width', width })),
  ];
  for (const action of actions) assert.equal(reduce(state, /** @type {ShellAction} */ (action)), state);
  const compact = setMode(state, 'compact-focus');
  const missingPanel = /** @type {ShellAction} */ ({ type: 'set-panel', collapsed: true });
  assert.equal(reduce(compact, missingPanel), compact);
  const taste = createShell('page-builder', { mode: 'side-by-side-taste' });
  for (const ratio of [NaN, Infinity, null, '0.6']) {
    assert.equal(reduce(taste, { type: 'set-split-ratio', ratio: /** @type {number} */ (ratio) }), taste);
  }
});

test('invalid initial settings fail', () => {
  assert.throws(() => createShell(/** @type {never} */ ('constructor')), /Unknown shell profile/);
  assert.throws(() => createShell('email-composer', { activeSurface: 'web' }), /Surface unavailable/);
  assert.throws(() => createShell('page-builder', { mode: /** @type {never} */ ('toString') }), /Unknown shell mode/);
  assert.throws(() => createShell('page-builder', { width: -1 }), /viewport width/);
  assert.throws(() => createShell('page-builder', { splitRatio: Infinity }), /split ratio/);
});
