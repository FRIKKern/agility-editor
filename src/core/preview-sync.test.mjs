import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planMailPreview } from './mail-preview.js';
import { projectFocusAcrossSurfaces, resolveSurfaceSplitView, syncSurfaceCursor } from './preview-sync.js';
import { moveTuiFocus, planTuiFlow } from './tui-flow.js';
import { buildWebSnapshot } from './web-snapshot.js';

/** @typedef {import('./preview-sync.js').Projections} Projections */

/** @returns {Projections} */
function previews() {
  return {
    tui: { blocks: [
      { id: 'related', top: 3, boundFieldRefs: ['page.subtitle'] },
      { id: 'title', top: 14, binding: { field: 'page.title' } },
    ], maxScrollTop: 9 },
    web: { blocks: [
      { id: 'intro', top: 0, boundFieldRefs: ['page.title.long'] },
      { id: 'title', top: 64, binding: { field: 'page.title' },
        intent: { boundFieldRefs: ['doc.page.title', 'page.subtitle'] } },
      { id: 'related', top: 128, binding: { field: 'doc.page.subtitle' } },
    ] },
    mail: { blocks: [
      { id: 'related', boundFieldRefs: ['page.subtitle'] },
      { id: 'title', binding: { field: 'doc.page.title' } },
    ] },
  };
}

test('projects an active selection, all attached fields and local scroll anchors in Tier-1 order', () => {
  const projections = previews();
  const cursor = syncSurfaceCursor(projections, { surface: 'web', blockId: 'title' });
  assert.deepEqual(cursor, { surface: 'web', blockId: 'title', bindingPath: null,
    highlightedFields: ['doc.page.subtitle', 'doc.page.title'], anchorBlockId: 'title' });
  const view = resolveSurfaceSplitView(projections, cursor);
  assert.equal(view.activeSurface, 'web');
  assert.deepEqual(view.panes, [
    { surface: 'web', available: true, active: true, blockId: 'title',
      highlightedBlockIds: ['title', 'related'], scrollAnchor: { blockId: 'title', scrollTop: 64 } },
    { surface: 'email', available: true, active: false, blockId: 'title',
      highlightedBlockIds: ['related', 'title'], scrollAnchor: { blockId: 'title', scrollTop: null } },
    { surface: 'tui', available: true, active: false, blockId: 'title',
      highlightedBlockIds: ['related', 'title'], scrollAnchor: { blockId: 'title', scrollTop: 9 } },
  ]);
  assert.deepEqual(projectFocusAcrossSurfaces(projections, cursor), view.panes);
});

test('accepts mail as an origin and a projection key, with email taking precedence', () => {
  const projections = previews();
  const input = /** @type {const} */ ({ surface: 'mail', blockId: 'title' });
  const view = resolveSurfaceSplitView(projections, input);
  assert.equal(view.activeSurface, 'email');
  assert.equal(view.cursor.surface, 'email');
  assert.deepEqual(view.cursor.highlightedFields, ['doc.page.title']);
  assert.deepEqual(view, resolveSurfaceSplitView(projections, { ...input, surface: 'email' }));
  const canonical = { ...projections, email: { blocks: [{ id: 'title', top: 10 }] } };
  assert.deepEqual(resolveSurfaceSplitView(canonical, input).panes[1].scrollAnchor, {
    blockId: 'title', scrollTop: 10,
  });
  assert.equal(resolveSurfaceSplitView({ ...canonical, email: null }, input).panes[1].available, false);
});

test('updates field highlights from a fresh projection and allows field-only focus', () => {
  const projections = previews();
  const oldCursor = syncSurfaceCursor(projections, { surface: 'tui', blockId: 'title' });
  const fresh = { ...projections, tui: { blocks: [{ id: 'title', binding: { field: 'page.subtitle' } }] } };
  assert.deepEqual(resolveSurfaceSplitView(fresh, oldCursor).cursor.highlightedFields, ['doc.page.subtitle']);
  const view = resolveSurfaceSplitView(fresh, { surface: 'mail', bindingPath: 'page.subtitle' });
  assert.equal(view.cursor.bindingPath, 'doc.page.subtitle');
  assert.deepEqual(view.panes.map((pane) => [pane.blockId, pane.highlightedBlockIds, pane.scrollAnchor]), [
    [null, ['title', 'related'], null], [null, ['related'], null], [null, ['title'], null],
  ]);
  const override = syncSurfaceCursor(fresh, { ...oldCursor, bindingPath: 'doc.page.title' });
  assert.deepEqual(override.highlightedFields, ['doc.page.title']);
});

test('aligns missing anchors by source reading order and breaks ties towards the preceding block', () => {
  const projections = {
    web: { blocks: [{ id: 'a', top: 48 }, { id: 'b', top: 80 },
      { id: 'c', top: 112, boundFieldRefs: ['label'] }, { id: 'd', top: 176 }] },
    email: { blocks: [{ id: 'd', top: 0, boundFieldRefs: ['label'] }, { id: 'b', top: 120 }] },
    tui: { blocks: [{ id: 'a', top: 3 }, { id: 'local-only', top: 8 }] },
  };
  const view = resolveSurfaceSplitView(projections, { surface: 'web', blockId: 'c' });
  assert.deepEqual(view.panes.map((pane) => pane.blockId), ['c', null, null]);
  assert.deepEqual(view.panes.map((pane) => pane.highlightedBlockIds), [['c'], ['d'], []]);
  assert.deepEqual(view.panes.map((pane) => pane.scrollAnchor), [
    { blockId: 'c', scrollTop: 112 }, { blockId: 'b', scrollTop: 120 }, { blockId: 'a', scrollTop: 3 },
  ]);
  const independent = projectFocusAcrossSurfaces(projections, { surface: 'email', blockId: 'b', anchorBlockId: 'd' });
  assert.equal(independent[1].blockId, 'b');
  assert.deepEqual(independent[1].scrollAnchor, { blockId: 'd', scrollTop: 0 });
  assert.equal(independent[2].scrollAnchor, null);
  const disabled = projectFocusAcrossSurfaces(projections, { blockId: 'b', anchorBlockId: null });
  assert.deepEqual(disabled.map((pane) => pane.scrollAnchor), [null, null, null]);
});

test('keeps missing panes inert and restores a retained cursor when a projection arrives', () => {
  const projections = { web: {}, mail: { blocks: [] }, tui: previews().tui };
  const view = resolveSurfaceSplitView(projections, { surface: 'web', blockId: 'title' });
  assert.equal(view.activeSurface, 'email');
  assert.equal(view.cursor.surface, 'web');
  assert.deepEqual(view.panes[0], { surface: 'web', available: false, active: false, blockId: null,
    highlightedBlockIds: [], scrollAnchor: null });
  assert.equal(view.panes[1].available, true);
  assert.deepEqual(view.panes[2].scrollAnchor, { blockId: 'title', scrollTop: 9 });
  const restored = resolveSurfaceSplitView({ ...projections, web: previews().web }, view.cursor);
  assert.equal(restored.activeSurface, 'web');
  assert.equal(restored.panes[0].blockId, 'title');
  assert.equal(resolveSurfaceSplitView().activeSurface, null);
  assert.equal(syncSurfaceCursor().surface, null);
  const unknown = projectFocusAcrossSurfaces(previews(), { blockId: 'removed' });
  assert.ok(unknown.every((pane) => pane.blockId === null && pane.scrollAnchor === null));
});

test('returns deeply frozen snapshots and leaves caller data and order intact', () => {
  const projections = previews();
  const input = { surface: /** @type {const} */ ('web'), blockId: 'title' };
  const before = structuredClone({ projections, input });
  const view = resolveSurfaceSplitView(projections, input);
  assert.deepEqual({ projections, input }, before);
  for (const result of [view, view.cursor, view.cursor.highlightedFields, view.panes,
    ...view.panes.flatMap((pane) => [pane, pane.highlightedBlockIds, pane.scrollAnchor])]) {
    assert.ok(Object.isFrozen(result));
  }
  assert.ok(!Object.isFrozen(projections.web.blocks));
  assert.ok(!Object.isFrozen(input));
  input.blockId = 'related';
  assert.equal(view.cursor.blockId, 'title');
});

test('rejects accessors on cursor, panes, block records and array elements without running them', () => {
  let reads = 0;
  /** @param {object} value @param {string} key */
  const accessor = (value, key) => Object.defineProperty(value, key, { get() { reads++; return null; } });
  for (const key of ['surface', 'blockId', 'bindingPath', 'anchorBlockId']) {
    assert.throws(() => syncSurfaceCursor(previews(), accessor({}, key)), /requires a data property/);
  }
  for (const value of [
    accessor({}, 'web'), accessor({}, 'mail'), { tui: accessor({}, 'blocks') },
    { mail: accessor({ blocks: [] }, 'maxScrollTop') }, { web: { blocks: accessor([{}], '0') } },
    { web: { blocks: [accessor({}, 'id')] } }, { web: { blocks: [accessor({ id: 'a' }, 'top')] } },
    { web: { blocks: [{ id: 'a', binding: accessor({}, 'field') }] } },
    { web: { blocks: [{ id: 'a', intent: accessor({}, 'boundFieldRefs') }] } },
    { web: { blocks: [{ id: 'a', boundFieldRefs: accessor(['a'], '0') }] } },
    Object.defineProperty({}, 'email', { set() { reads++; } }),
  ]) {
    assert.throws(() => projectFocusAcrossSurfaces(value), /requires a data property/);
  }
  assert.equal(reads, 0);
});

test('ignores inherited properties and treats block IDs as opaque data', () => {
  let reads = 0;
  const proto = { get web() { reads++; return {}; }, get blockId() { reads++; return 'title'; } };
  const projections = Object.create(proto);
  projections.mail = { blocks: [{ id: '__proto__', binding: { field: 'title' } }] };
  const input = Object.create(proto);
  input.surface = 'mail';
  assert.equal(syncSurfaceCursor(projections, input).blockId, null);
  Object.defineProperty(input, 'blockId', { value: '__proto__' });
  const view = resolveSurfaceSplitView(projections, input);
  assert.equal(view.panes[0].available, false);
  assert.equal(view.panes[1].blockId, '__proto__');
  assert.deepEqual(view.panes[1].highlightedBlockIds, ['__proto__']);
  assert.equal(reads, 0);
});

test('rejects malformed data that would make alignment or identity ambiguous', () => {
  assert.throws(() => syncSurfaceCursor({}, JSON.parse('{"surface":"sms"}')), /Unsupported Tier-1/);
  assert.throws(() => syncSurfaceCursor({}, { bindingPath: 'doc.constructor.name' }), /safe Document Field/);
  assert.throws(() => syncSurfaceCursor({ web: { blocks: [{ id: 'a' }, { id: 'a' }] } }), /unique ID/);
  assert.throws(() => syncSurfaceCursor({ web: { blocks: new Array(1) } }), /data at index 0/);
  assert.throws(() => syncSurfaceCursor({ web: { blocks: [{ id: 'a', top: Infinity }] } }), /finite/);
  assert.throws(() => syncSurfaceCursor({ web: { blocks: [], maxScrollTop: -1 } }), /nonnegative/);
});

test('carries one focus event across the Web, Mail and TUI projection pipelines', () => {
  /** @type {import('../model/types.js').Section} */
  const section = {
    id: 'main', type: 'section',
    blocks: [
      { id: 'lead', type: 'heading', heading: 'Release notes', binding: { field: 'headline' } },
      { id: 'repeat', type: 'paragraph', text: 'More news', binding: { field: 'headline' } },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.s', gap: 'token:gap.s' }, relations: [],
      frames: { wide: { ref: true, cols: 4, places: {
        lead: { area: [1, 1, 2, 5] }, repeat: { area: [3, 1, 4, 5] },
      } } },
    },
  };
  const web = buildWebSnapshot(section).frames.wide;
  const mail = planMailPreview(section, {
    schema: { type: 'page', fields: [{ name: 'headline', type: 'string', title: 'Headline' }] },
    doc: { headline: 'Release notes' },
  }).checkpoint.mail;
  const tui = planTuiFlow(section, { rows: 1 });
  const view = resolveSurfaceSplitView({
    web: { blocks: web.blocks.map(({ id, box, boundFieldRefs }) => ({ id, top: box.y, boundFieldRefs })) },
    mail: { blocks: mail.chunks.flatMap(({ nodes }) => nodes.map(({ id, boundFields }) => ({
      id, boundFieldRefs: boundFields.map(({ field }) => field.name),
    }))) },
    tui: { blocks: tui.readingOrder.map((id) => {
      const { area, bindingPath } = tui.targets[id];
      return { id, top: area[0] - 1, boundFieldRefs: bindingPath ? [bindingPath] : [] };
    }), maxScrollTop: tui.contentRows - tui.viewport.rows },
  }, { ...moveTuiFocus(tui, 'End'), surface: 'tui' });
  assert.equal(view.activeSurface, 'tui');
  assert.ok(view.panes.every((pane) => pane.blockId === 'repeat'));
  assert.deepEqual(view.panes.map((pane) => pane.highlightedBlockIds), Array(3).fill(['lead', 'repeat']));
  assert.deepEqual(view.panes.map((pane) => pane.scrollAnchor.scrollTop), [80, null, 2]);
});
