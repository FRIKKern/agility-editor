import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeSnapGuides, formatAreaBadge, renderCanvasGuides } from './guides.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Relation} Relation */
/** @typedef {Parameters<typeof renderCanvasGuides>[1]} GuideState */

/**
 * @param {Record<string, Area>} areas @param {Relation[]} [relations] @param {string[]} [unplaced] @returns {Section}
 */
function sectionWith(areas, relations = [], unplaced = []) {
  const places = Object.fromEntries(Object.entries(areas).map(([id, area]) => [id, { area }]));
  return {
    type: 'section', id: 's', blocks: [...Object.keys(places), ...unplaced].map((id) => ({ id, type: 'text' })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations,
      frames: { wide: { cols: 24, ref: true, places } } },
  };
}

test('named edge guides group all peers and sort by axis, line and matching ID', () => {
  /** @type {Area} */
  const candidate = [3, 2, 7, 6];
  /** @type {Record<string, Area>} */
  const areas = {
    zeta: [1, 2, 2, 4], active: candidate, end: [9, 4, 10, 6], lower: [5, 9, 7, 11],
    upper: [3, 10, 5, 12], alpha: [9, 2, 11, 4], other: [9, 12, 10, 15],
  };
  const expected = [
    { axis: 'col', line: 2, edge: 'left', matches: ['alpha', 'zeta'] },
    { axis: 'col', line: 6, edge: 'right', matches: ['end'] },
    { axis: 'row', line: 3, edge: 'top', matches: ['upper'] },
    { axis: 'row', line: 7, edge: 'bottom', matches: ['lower'] },
  ];
  const reversed = Object.fromEntries(Object.entries(areas).reverse());
  for (const order of [areas, reversed]) {
    const section = sectionWith(order);
    const before = structuredClone(section);
    assert.deepEqual(computeSnapGuides(section, 'wide', 'active', candidate), expected);
    assert.deepEqual(section, before);
  }
});

test('opposite edges across a gap and nearby lines produce no guide', () => {
  const section = sectionWith({
    active: [3, 3, 7, 7], west: [8, 1, 10, 3], east: [8, 7, 11, 10],
    north: [1, 10, 3, 12], south: [7, 10, 9, 12], near: [2, 2, 8, 8],
  });
  assert.deepEqual(computeSnapGuides(section, 'wide', 'active', [3, 3, 7, 7]), []);
});

test('relations mark only matching edges shared with a placed member', () => {
  const section = sectionWith({
    active: [1, 2, 5, 6], member: [1, 9, 5, 15], bystander: [1, 9, 6, 15], right: [7, 5, 8, 6],
  }, [
    { rel: 'lead', block: 'active' },
    { rel: 'align', edge: 'top', blocks: ['member', 'unplaced', 'active'] },
    { rel: 'align', edge: 'top', blocks: ['active', 'member'] },
    { rel: 'align', edge: 'bottom', blocks: ['active', 'bystander', 'unplaced'] },
    { rel: 'align', edge: 'left', blocks: ['active', 'member'] },
    { rel: 'align', edge: 'right', blocks: ['right', 'member'] },
  ], ['unplaced']);
  assert.deepEqual(computeSnapGuides(section, 'wide', 'active', [1, 2, 5, 6]), [
    { axis: 'col', line: 6, edge: 'right', matches: ['right'] },
    { axis: 'row', line: 1, edge: 'top', matches: ['bystander', 'member'], relation: true },
    { axis: 'row', line: 5, edge: 'bottom', matches: ['member'] },
  ]);
});

test('derived placements match the canvas and explicit compact placements take precedence', () => {
  const section = sectionWith({ active: [1, 4, 3, 10], peer: [7, 3, 9, 10] }, [
    { rel: 'align', edge: 'right', blocks: ['active', 'peer'] },
  ]);
  section.layout.frames.compact = { cols: 8 };
  assert.deepEqual(computeSnapGuides(section, 'compact', 'active', [1, 1, 3, 9]), [
    { axis: 'col', line: 1, edge: 'left', matches: ['peer'] },
    { axis: 'col', line: 9, edge: 'right', matches: ['peer'], relation: true },
  ]);
  section.layout.frames.compact.places = { peer: { area: [1, 3, 4, 8] } };
  assert.deepEqual(computeSnapGuides(section, 'compact', 'active', [1, 1, 3, 9]), [
    { axis: 'row', line: 1, edge: 'top', matches: ['peer'] },
  ]);
  section.layout.frames.compact.places = {};
  assert.deepEqual(computeSnapGuides(section, 'compact', 'active', [1, 1, 3, 9]), []);
});

test('guides enforce the last column line for candidates and peers', () => {
  const section = sectionWith({ peer: [1, 3, 4, 8], overflow: [1, 2, 3, 10] });
  section.layout.frames.wide.cols = 8;
  assert.deepEqual(computeSnapGuides(section, 'wide', 'active', [1, 2, 3, 10]), []);
  assert.deepEqual(computeSnapGuides(section, 'wide', 'active', [1, 2, 3, 9]), [
    { axis: 'row', line: 1, edge: 'top', matches: ['peer'] },
  ]);
});

test('missing sections, frames, reference frames and peer areas yield no guides', () => {
  const section = sectionWith({ peer: [1, 1, 3, 9] }, [], ['unplaced']);
  /** @type {Area} */
  const area = [1, 1, 3, 9];
  assert.deepEqual(computeSnapGuides(null, 'wide', 'active', area), []);
  assert.deepEqual(computeSnapGuides(section, 'missing', 'active', area), []);
  assert.deepEqual(computeSnapGuides(section, 'toString', 'active', area), []);
  assert.deepEqual(computeSnapGuides(section, 'wide', 'active', null), []);
  section.layout.frames.wide.places.peer = null;
  assert.deepEqual(computeSnapGuides(section, 'wide', 'active', area), []);
  section.layout.frames = { compact: { cols: 8 } };
  assert.deepEqual(computeSnapGuides(section, 'compact', 'active', area), []);
});

test('badge uses inclusive tracks for both axes and shortens one-track spans', () => {
  assert.equal(formatAreaBadge([1, 2, 5, 16]), 'Col 2–15 · Row 1–4');
  assert.equal(formatAreaBadge([8, 24, 9, 25]), 'Col 24 · Row 8');
  assert.equal(formatAreaBadge([1, 1, 4, 2]), 'Col 1 · Row 1–3');
  assert.equal(formatAreaBadge([2, 1, 3, 4]), 'Col 1–3 · Row 2');
});

test('invalid areas produce neither coordinates nor alignment guides', () => {
  const section = sectionWith({ peer: [1, 1, 3, 3] });
  for (const area of [undefined, null, [], [1, 1, 1, 3], [1, 3, 3, 1], [0, 1, 2, 3],
    [1, 1.5, 3, 3], [1, '1', 3, 3], [1, 1, Infinity, 3], [1, , 3, 3]]) {
    assert.equal(formatAreaBadge(area), '');
    assert.deepEqual(computeSnapGuides(section, 'wide', 'active', area), []);
  }
});

class ElementStub {
  /** @type {ElementStub[]} */ children = [];
  dataset = /** @type {DOMStringMap} */ ({});
  attributes = new Map();
  /** @type {Record<string, string | ((name: string, value: string) => void)>} */
  style = { setProperty(name, value) { this[name] = value; } };
  textContent = '';

  constructor(ownerDocument) { this.ownerDocument = ownerDocument; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  toggleAttribute(name, force) {
    if (force) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  append(...nodes) {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  remove() {
    const { children } = this.parent;
    children.splice(children.indexOf(this), 1);
    this.parent = null;
  }
}

const GRID = 'agility-grid-guides';
const SNAP = 'agility-snap-guide';
const BADGE = 'agility-area-badge';

function canvasFixture() {
  const doc = { createElement: (tag) => {
    assert.equal(tag, 'div');
    return new ElementStub(doc);
  } };
  const canvas = doc.createElement('div');
  const slot = (name) => canvas.children.filter((node) => node.dataset.slot === name);
  const render = (/** @type {GuideState} */ state) =>
    renderCanvasGuides(/** @type {HTMLElement} */ (/** @type {unknown} */ (canvas)), state);
  return { canvas, doc, slot, render };
}

test('render mounts pointer-transparent slots and anchors every side to its actual track edge', () => {
  const { canvas, slot, render } = canvasFixture();
  /** @type {Area} */
  const area = [2, 1, 4, 5];
  const section = sectionWith({ peer: area });
  render({ cols: 4, showGrid: true, guides: computeSnapGuides(section, 'wide', 'active', area), activeArea: area });

  assert.equal(canvas.children.length, 6);
  for (const node of canvas.children) {
    assert.equal(node.attributes.get('aria-hidden'), 'true');
    assert.equal(node.style.position, 'absolute');
    assert.equal(node.style.pointerEvents, 'none');
  }
  const [grid] = slot(GRID);
  assert.equal(grid.dataset.cols, '4');
  assert.equal(grid.children.length, 4);
  assert.equal(grid.style.gridColumn, '1 / -1');
  assert.equal(grid.style.columnGap, 'inherit');
  for (const track of grid.children) assert.equal(track.style.borderInline, '1px solid var(--ui-border)');

  const snaps = slot(SNAP);
  assert.deepEqual(snaps.map(({ dataset: { axis, line, edge }, style }) =>
    [axis, line, edge, style.gridColumn, style.gridRow, style[`border-${edge}`]]), [
    ['col', '1', 'left', '1 / 2', 'auto', '1px solid var(--ui-ring-border)'],
    ['col', '5', 'right', '4 / 5', 'auto', '1px solid var(--ui-ring-border)'],
    ['row', '2', 'top', '1 / -1', '2 / 3', '1px solid var(--ui-ring-border)'],
    ['row', '4', 'bottom', '1 / -1', '3 / 4', '1px solid var(--ui-ring-border)'],
  ]);
  assert.equal(slot(BADGE)[0].textContent, 'Col 1–4 · Row 2–3');
  assert.equal(slot(BADGE)[0].style.fontVariantNumeric, 'tabular-nums');
});

test('render deduplicates guides, reuses slots and removes stale overlays', () => {
  const { canvas, doc, slot, render } = canvasFixture();
  const block = doc.createElement('div');
  block.dataset.slot = 'agility-block';
  const nested = doc.createElement('div');
  nested.dataset.slot = GRID;
  block.append(nested);
  canvas.append(block);

  /** @type {GuideState} */
  const state = { cols: 4, showGrid: true, activeArea: [1, 2, 4, 4], guides: [
    { axis: 'col', edge: 'left', line: 2, matches: ['peer'], relation: true },
    { axis: 'row', edge: 'top', line: 1, matches: ['peer'] },
  ] };
  const guides = [...state.guides, { ...state.guides[0], relation: false }];
  render({ ...state, guides });
  assert.equal(slot(SNAP).length, 2);
  const children = [...canvas.children];
  const [grid] = slot(GRID), [snap, staleSnap] = slot(SNAP), [badge] = slot(BADGE);
  const firstTrack = grid.children[0];
  assert.equal(snap.attributes.get('data-relation'), '');
  assert.equal(snap.style['border-left'], '2px solid var(--ui-ring-border)');
  render({ ...state, guides: guides.toReversed() });
  assert.equal(canvas.children.length, children.length);
  canvas.children.forEach((child, index) => assert.equal(child, children[index]));
  assert.equal(grid.children[0], firstTrack);
  assert.equal(snap.attributes.get('data-relation'), '');

  const duplicate = doc.createElement('div');
  Object.assign(duplicate.dataset, snap.dataset);
  canvas.append(duplicate);
  render({ cols: 2, showGrid: true, activeArea: [4, 2, 5, 3], guides: [{ ...state.guides[0], relation: false }] });
  assert.equal(slot(GRID)[0], grid);
  assert.equal(grid.children.length, 2);
  assert.equal(grid.style.gridTemplateColumns, 'repeat(2, minmax(0, 1fr))');
  assert.equal(slot(SNAP).length, 1);
  assert.equal(slot(SNAP)[0], snap);
  assert.equal(staleSnap.parent, null);
  assert.equal(snap.attributes.has('data-relation'), false);
  assert.equal(snap.style['border-left'], '1px solid var(--ui-ring-border)');
  assert.equal(slot(BADGE)[0], badge);
  assert.equal(badge.textContent, 'Col 2 · Row 4');

  render({ ...state, showGrid: false });
  assert.equal(slot(GRID).length, 0);
  assert.equal(slot(SNAP).length, 2);
  assert.equal(slot(BADGE)[0], badge);
  canvas.append(duplicate);
  render({ cols: 2, activeArea: null });
  assert.deepEqual(canvas.children, [block]);
  assert.deepEqual(block.children, [nested]);
});

test('render can remount after the canvas replaces its children', () => {
  const { canvas, slot, render } = canvasFixture();
  render({ cols: 1, showGrid: true });
  const [grid] = slot(GRID);
  canvas.replaceChildren();
  render({ cols: 1, showGrid: true });
  assert.equal(slot(GRID).length, 1);
  assert.notEqual(slot(GRID)[0], grid);
});
