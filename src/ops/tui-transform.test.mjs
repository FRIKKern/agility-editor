import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTuiFocusOrder, transformWebToTui, verifyTuiSurfaceIntegrity } from './tui-transform.js';

/** @returns {import('./tui-transform.js').WebSection} */
function section() {
  return {
    type: 'section',
    id: 'intro',
    role: 'banner',
    theme: 'token:surface.paper',
    blocks: [
      { id: 'title', type: 'heading', heading: 'A field guide to the island', level: 1 },
      { id: 'image', type: 'figure', caption: 'Arrival by ferry',
        child: { type: 'image', src: '/ferry.webp', alt: 'Ferry approaching the quay', width: 800, height: 450 },
        fit: 'cover', crop: { x: 10, y: 20, width: 780, height: 420 }, appearance: { border: 'token:border.m' } },
      { id: 'details', type: 'paragraph', content: { blocks: [{ type: 'text', text: 'Bring a coat.' }] } },
    ],
    layout: {
      mode: 'place',
      grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 24, ref: true, places: {
          title: { area: [1, 1, 3, 13] },
          image: { area: [1, 13, 4, 25], focal: [0.35, 0.65] },
          details: { area: [4, 1, 5, 25] },
        } },
        compact: { cols: 8, places: {
          title: { area: [1, 1, 2, 9] },
          image: { area: [2, 1, 4, 9], focal: [0.7, 0.2] },
        } },
      },
      relations: [{ rel: 'lead', block: 'title' }],
    },
  };
}

for (const cols of [80, 100, 120, 97]) {
  test(`projects shared edges and keeps the whole source at ${cols} columns`, () => {
    const web = section();
    const surface = transformWebToTui(web, { cols });
    const seam = 1 + Math.round(cols / 2);
    assert.deepEqual(surface.nodes.map(({ area }) => area), [
      [1, 1, 3, seam], [1, seam, 4, cols + 1], [4, 1, 5, cols + 1],
    ]);
    assert.equal(surface.rows, 4);
    assert.deepEqual(surface.readingOrder, ['title', 'image', 'details']);
    assert.deepEqual(surface.focusOrder, surface.readingOrder);
    assert.deepEqual(surface, transformWebToTui(web, { cols }));
    assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
    assert.deepEqual({ ...surface.source, blocks: surface.nodes.map(({ block }) => block) }, web);
    assert.notEqual(surface.source.layout, web.layout);
    assert.notEqual(surface.nodes[1].block.child, web.blocks[1].child);
  });
}

test('narrow panes stack at full width and expand for an intact wide-glyph title', () => {
  const web = section();
  const title = '界'.repeat(45) + ' e\u0301'.repeat(21) + ' ⛴️';
  web.blocks[0].heading = title;
  const surface = transformWebToTui(web, { cols: 40 });
  const [heading, figure, paragraph] = surface.nodes;
  assert.equal(heading.title, title);
  assert.equal(heading.titleLines.join(''), title);
  assert.equal(heading.titleLines[0], '界'.repeat(20));
  assert.equal(heading.titleLines[1], '界'.repeat(20));
  for (const { area } of surface.nodes) assert.deepEqual([area[1], area[3]], [1, 41]);
  assert.equal(heading.area[2] - heading.area[0], heading.titleLines.length);
  assert.equal(figure.area[0], heading.area[2]);
  assert.equal(paragraph.area[0], figure.area[2]);
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
});

test('title growth gives a lower pane room without moving a side-by-side pane', () => {
  const web = section();
  const fullTitle = 'A'.repeat(130) + '\nFinish here';
  web.blocks[0].heading = fullTitle;
  const surface = transformWebToTui(web, { cols: 80 });
  const [heading, figure, paragraph] = surface.nodes;
  assert.deepEqual(heading.titleLines, ['A'.repeat(40), 'A'.repeat(40), 'A'.repeat(40), 'A'.repeat(10), 'Finish here']);
  assert.equal(heading.area[2], 6);
  assert.equal(figure.area[0], 1);
  assert.equal(paragraph.area[0], 6);
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
});

test('reflows overlapping, inverted and missing placements in block order', () => {
  const web = section();
  const { places } = web.layout.frames.wide;
  places.title.area = [3, 10, 6, 25];
  places.image.area = [1, 1, 4, 18];
  delete places.details;
  const surface = transformWebToTui(web);
  const [title, image, details] = surface.nodes;
  assert.equal(image.area[0], title.area[2]);
  assert.equal(details.area[0], image.area[2]);
  const shuffled = [details, image, title];
  assert.deepEqual(computeTuiFocusOrder(shuffled), ['title', 'image', 'details']);
  assert.deepEqual(shuffled, [details, image, title]);
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
});

test('preserves binding tokens, key, exact mode and independent interaction flags', () => {
  const web = section();
  web.blocks[0].binding = { field: 'hero.title', mode: 'text', fallback: 'Guide' };
  const coverBinding = { field: 'doc.cover', mode: /** @type {const} */ ('media'), token: 'field:cover' };
  web.blocks[1].binding = coverBinding;
  web.blocks[1].editable = false;
  web.blocks[2].binding = { field: 'details' };
  const surface = transformWebToTui(web);
  const [heading, figure, paragraph] = surface.nodes;
  assert.deepEqual(heading.binding, web.blocks[0].binding);
  assert.notEqual(heading.binding, web.blocks[0].binding);
  assert.equal(heading.fieldKey, 'hero.title');
  assert.equal(heading.fieldToken, 'doc.hero.title');
  assert.equal(heading.bindingMode, 'text');
  assert.equal(heading.editable, true);
  assert.deepEqual(heading.capabilities, { move: true, resize: true, edit: true, bind: true });
  assert.deepEqual(figure.binding, coverBinding);
  assert.equal(figure.fieldKey, 'doc.cover');
  assert.equal(figure.fieldToken, 'field:cover');
  assert.equal(figure.bindingMode, 'media');
  assert.equal(figure.editable, false);
  assert.deepEqual(figure.capabilities, { move: true, resize: true, edit: false, bind: false });
  assert.equal(paragraph.bindingMode, null);
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);

  const readOnly = transformWebToTui(web, { readOnly: true });
  assert.deepEqual(readOnly.focusOrder, surface.focusOrder);
  for (const node of readOnly.nodes) {
    assert.equal(node.editable, false);
    assert.deepEqual(node.capabilities, { move: false, resize: false, edit: false, bind: false });
  }
  assert.deepEqual(verifyTuiSurfaceIntegrity(readOnly), []);
});

test('retains figure content and summarizes crop, aspect and selected-frame focal coordinates', () => {
  const web = section();
  const surface = transformWebToTui(web, { frame: 'compact' });
  const [heading, figure, details] = surface.nodes;
  assert.equal(surface.frame, 'compact');
  assert.deepEqual(heading.area, [1, 1, 2, 81]);
  assert.deepEqual(details.area, [4, 1, 5, 81]);
  assert.deepEqual(figure.fallback, {
    kind: 'media',
    mediaType: 'image',
    src: '/ferry.webp',
    alt: 'Ferry approaching the quay',
    caption: 'Arrival by ferry',
    aspect: { width: 800, height: 450 },
    crop: { fit: 'cover', value: { x: 10, y: 20, width: 780, height: 420 } },
    focal: [0.7, 0.2],
  });
  assert.deepEqual(figure.block.appearance, { border: 'token:border.m' });
  assert.equal(heading.fallback, null);
  assert.equal(heading.binding, null);
  assert.equal(heading.fieldToken, null);
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
  assert.deepEqual(verifyTuiSurfaceIntegrity(JSON.parse(JSON.stringify(surface))), []);
});

test('keeps intentionally empty alt text and uses null for unavailable media metadata', () => {
  const web = section();
  web.blocks = [{ id: 'clip', type: 'video', alt: '', content: { src: '/clip.mp4', alt: 'Child alt' } }];
  delete web.layout;
  const surface = transformWebToTui(web);
  assert.equal(surface.frame, null);
  assert.deepEqual(surface.nodes[0].fallback, {
    kind: 'media', mediaType: 'video', src: '/clip.mp4', alt: '', caption: null,
    aspect: null, crop: { fit: null, value: null }, focal: null,
  });
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
});

test('integrity detects lost content and metadata, collisions, width overflow and changed traversal', () => {
  const web = section();
  web.blocks[0].binding = { field: 'title', mode: 'text' };
  const surface = transformWebToTui(web);
  /** @type {[string, (ir: typeof surface) => void][]} */
  const faults = [
    ['title', (ir) => { ir.nodes[0].titleLines[0] = 'A field guide'; }],
    ['metadata', (ir) => { ir.nodes[0].fieldKey = 'elsewhere'; }],
    ['metadata', (ir) => { ir.nodes[1].fallback.alt = null; }],
    ['metadata', (ir) => { ir.nodes[1].fallback.focal = null; }],
    ['overlap', (ir) => { ir.nodes[1].area[1] = 30; }],
    ['area', (ir) => { ir.nodes[1].area[3] = 82; }],
    ['rows', (ir) => { ir.rows += 1; }],
    ['focus-order', (ir) => { ir.focusOrder.reverse(); }],
    ['reading-order', (ir) => { ir.nodes.pop(); }],
    ['reading-order', (ir) => { ir.nodes.reverse(); }],
  ];
  for (const [code, breakSurface] of faults) {
    const edited = structuredClone(surface);
    breakSurface(edited);
    assert.ok(verifyTuiSurfaceIntegrity(edited).some((finding) => finding.code === code), String(code));
  }
});

test('refuses unsupported widths and ambiguous ids, and accepts an empty section', () => {
  const web = section();
  for (const cols of [39, 40.5, NaN, Infinity]) assert.throws(() => transformWebToTui(web, { cols }), RangeError);
  web.blocks[0].id = web.blocks[1].id;
  assert.throws(() => transformWebToTui(web), TypeError);
  web.blocks = [];
  const surface = transformWebToTui(web);
  assert.equal(surface.rows, 0);
  assert.deepEqual(surface.nodes, []);
  assert.deepEqual(surface.focusOrder, []);
  assert.deepEqual(verifyTuiSurfaceIntegrity(surface), []);
});
