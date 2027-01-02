import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPointer, measureGrid } from './pointer.js';

/** @param {boolean} [frames] whether the window draws in frames, each one drawn by `frame()` */
function setup(frames = false) {
  const handlers = new Map(), commits = [], ghosts = new Set(), queue = [], view = new Map();
  const style = { gridTemplateColumns: '30px '.repeat(10), gridTemplateRows: '30px 30px 30px 30px',
    borderLeftWidth: '3px', borderTopWidth: '2px', paddingLeft: '13px', paddingTop: '19px',
    columnGap: '10px', rowGap: '10px' };
  let top = 80, left = 30, capture;
  const rect = () => ({ left, top });
  /** What an element has, for the picture of the block in the hand. What it stands in has a style of its own, as every
   * element of a page. @returns {any} */
  const part = () => ({ dataset: {}, style: {}, children: [], setAttribute() {}, removeAttribute() {}, append() {},
    after() {}, remove() { ghosts.delete(this); }, querySelectorAll: () => [], cloneNode: part,
    getBoundingClientRect: rect, ownerDocument,
    parentElement: { style: { overflowX: '' }, getBoundingClientRect: rect } });
  const ownerDocument = {
    defaultView: { getComputedStyle: () => style,
      addEventListener: (name, listener) => view.set(name, listener),
      removeEventListener: (name) => view.delete(name),
      ...(frames && { requestAnimationFrame: (run) => queue.push(run) }) },
    createElement: part,
  };
  const block = { ...part(), isConnected: true, hasAttribute: () => true,
    getBoundingClientRect: () => ({ left: left + 136, top: top + 61, width: 110, height: 110 }) };
  const canvas = /** @type {any} */ ({ ...part(),
    dataset: { cols: '10' }, style: {}, getBoundingClientRect: rect,
    contains: (node) => node === block, append: (ghost) => ghosts.add(ghost),
    addEventListener: (name, listener) => handlers.set(name, listener),
    setPointerCapture: (id) => { capture = id; }, hasPointerCapture: (id) => id === capture,
    releasePointerCapture: () => { capture = undefined; },
  });
  /** @type {import('../model/types.js').Section} */
  const section = { type: 'section', id: 's', blocks: [{ type: 'heading', id: 'hero', heading: 'Welcome' },
    { type: 'paragraph', id: 'top', text: 'Above it.' }],
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
      wide: { cols: 10, ref: true, places: { hero: { area: [2, 4, 5, 7] }, top: { area: [1, 1, 2, 2] } } },
    } } };
  let context = { section, frame: 'wide', epoch: 1, ids: ['hero'], selGen: 1 };
  const pointer = createPointer(canvas, { context: () => context,
    commit: (op, label) => commits.push({ op, label }) });
  const event = (clientX, clientY, overrides = {}) => /** @type {any} */ ({
    isPrimary: true, button: 0, pointerId: 4, clientX, clientY, defaultPrevented: false,
    target: { closest: (selector) => selector.startsWith('[data-resize]') ? null : block },
    preventDefault() { this.defaultPrevented = true; }, ...overrides,
  });
  const start = (edge = '', overrides = {}) => pointer.start(event(180, 160, {
    target: { closest: (selector) => !selector.startsWith('[data-resize]') ? block
      : edge ? { dataset: { resize: edge } } : null },
    ...overrides,
  }), 'hero');
  const send = (name, dx, dy, overrides = {}) => handlers.get(name)(event(180 + dx, 160 + dy, overrides));
  return { canvas, style, pointer, ghosts, commits, start, send, capture: () => capture,
    scroll(up = 20, across = 5) { top -= up; left -= across; view.get('scroll')?.(); },
    frame() { for (const run of queue.splice(0)) run(); },
    rebind() { context = { ...context, epoch: 2 }; }, lock() { context = null; } };
}

test('grid measurement reads CSS tracks, gaps, border, padding and current scroll position', () => {
  const f = setup();
  const measure = measureGrid(f.canvas);
  assert.deepEqual(measure.grid.cols, Array(10).fill(30));
  assert.deepEqual(measure.grid.colStart, [0, 40, 80, 120, 160, 200, 240, 280, 320, 360]);
  assert.equal(measure.grid.pitch, 40);
  const ev = { clientX: 166, clientY: 141, shiftKey: true, altKey: false };
  assert.deepEqual(measure.point(ev), { x: 120, y: 40, shift: true, alt: false });
  f.scroll();
  assert.deepEqual(measure.point(ev), { x: 125, y: 60, shift: true, alt: false });
  f.style.gridTemplateRows = 'none';
  assert.equal(measureGrid(f.canvas), null);
});

test('grid measurement refuses a grid with no usable row step or no columns the snapshot keeps', () => {
  const f = setup();
  f.style.gridTemplateRows = '0px 30px';
  f.style.rowGap = '0px';
  assert.equal(measureGrid(f.canvas), null);
  f.style.rowGap = '10px';
  assert.equal(measureGrid(f.canvas).grid.pitch, 10);
  f.style.gridTemplateColumns = '1e308px '.repeat(10);
  assert.equal(measureGrid(f.canvas), null);
});

test('a Number.isFinite replaced after load does not let an Infinity row step through', () => {
  const f = setup();
  f.style.gridTemplateRows = '0px 30px';
  f.style.rowGap = '0px';
  const isFinite = Number.isFinite;
  Number.isFinite = () => true;
  try {
    assert.equal(measureGrid(f.canvas), null);
  } finally {
    Number.isFinite = isFinite;
  }
  assert.equal(Number.isFinite, isFinite);
});

test('a press waits for the threshold and tracks only its captured pointer', () => {
  const f = setup();
  f.start('', { isPrimary: false });
  f.start('', { button: 2 });
  assert.equal(f.capture(), undefined);
  f.start();
  assert.equal(f.capture(), 4);
  f.send('pointermove', 3, 0);
  f.send('pointermove', 40, 0, { pointerId: 7 });
  f.send('pointerup', 40, 0, { pointerId: 7 });
  assert.equal(f.ghosts.size, 0);
  f.send('pointermove', 40, 0);
  assert.equal(f.ghosts.size, 1);
  assert.equal([...f.ghosts][0].style.left, '173px');
  assert.equal(f.commits.length, 0);
  f.send('pointerup', 40, 0);
  assert.deepEqual(f.commits, [{ label: 'Moved Heading “Welcome”',
    op: { op: 'place', section: 's', frame: 'wide', id: 'hero', area: [2, 5, 5, 8] } }]);
  assert.equal(f.ghosts.size, 0);
  assert.equal(f.capture(), undefined);
});

test('an unsnapped drop and a drag back to the starting area both produce zero operations', () => {
  const f = setup();
  f.start();
  f.send('pointerup', 2, 0);
  f.start();
  f.send('pointermove', 40, 0);
  f.send('pointermove', 0, 0);
  f.send('pointerup', 0, 0);
  assert.equal(f.ghosts.size, 0);
  assert.deepEqual(f.commits, []);
});

test('resize forwards Shift for corner ratio and Alt for live mirrored pulls', () => {
  const f = setup();
  f.start('se');
  f.send('pointermove', 40, 0, { altKey: true });
  assert.equal([...f.ghosts][0].style.width, '190px');
  f.send('pointermove', 40, 0, { shiftKey: true });
  assert.equal([...f.ghosts][0].style.width, '150px');
  assert.equal([...f.ghosts][0].style.height, '150px');
  f.send('pointerup', 40, 0, { shiftKey: true, altKey: true });
  assert.deepEqual(f.commits, [{ label: 'Resized Heading “Welcome”',
    op: { op: 'place', section: 's', frame: 'wide', id: 'hero', area: [1, 3, 6, 8] } }]);
});

test('cancel, lost capture and controller invalidation release the pointer without a drop', () => {
  const f = setup();
  for (const cancel of [f.pointer.cancel, () => f.send('pointercancel', 40, 0),
    () => f.send('lostpointercapture', 40, 0), () => { f.rebind(); f.pointer.check(); }]) {
    f.start('e');
    f.send('pointermove', 40, 0);
    assert.equal(f.ghosts.size, 1);
    cancel();
    f.send('pointerup', 40, 0);
    assert.equal(f.ghosts.size, 0);
    assert.equal(f.capture(), undefined);
  }
  f.lock();
  f.start('e');
  assert.equal(f.capture(), undefined);
  assert.deepEqual(f.commits, []);
});

test('let go outside the window a size is kept, and a carried block goes home', () => {
  const f = setup(), above = { clientY: -5 };
  f.start('e');
  f.send('pointermove', 80, 0);
  f.send('pointerup', 80, 0, above);
  assert.deepEqual(f.commits.map(({ op }) => op.area), [[2, 4, 5, 9]]);
  f.start();
  f.send('pointermove', 80, 0);
  f.send('pointerup', 80, 0, above);
  assert.equal(f.commits.length, 1);
});

test('Alt at press copies on drop, while late Alt leaves a plain drag', () => {
  const f = setup();
  f.start('', { altKey: true });
  f.send('pointerup', 2, 0);
  assert.deepEqual(f.commits, []);
  f.start('', { altKey: true });
  f.send('pointerup', 80, 0, { altKey: false });
  f.start();
  f.send('pointerup', 80, 0, { altKey: true });
  const move = { op: 'place', section: 's', frame: 'wide', id: 'hero', area: [2, 6, 5, 9] };
  assert.deepEqual(f.commits[0].op, [
    { op: 'insert-after', section: 's', afterId: 'hero',
      block: { id: 'hero-copy', type: 'heading', heading: 'Welcome' } },
    { ...move, id: 'hero-copy', z: 1 },
  ]);
  assert.deepEqual(f.commits[1].op, move);
});

test('Shift on a corner keeps the original square instead of the free pull height', () => {
  const f = setup();
  for (const shiftKey of [false, true]) {
    f.start('se', { shiftKey });
    f.send('pointerup', 80, 0, { shiftKey });
  }
  assert.deepEqual(f.commits.map(({ op }) => op.area), [[2, 4, 5, 9], [2, 4, 7, 9]]);
});

test('letting go stores what was last drawn, however far the pointer or the page has gone since', () => {
  const landed = (/** @type {(f: ReturnType<typeof setup>) => void} */ after) => {
    const f = setup(true);
    f.start();
    f.send('pointermove', 80, 0);
    const shown = [...f.ghosts][0].style.left;
    after(f);
    assert.equal(shown, '213px');
    return f.commits.map(({ op }) => op.area);
  };
  assert.deepEqual(landed((f) => f.send('pointerup', 160, 0)), [[2, 6, 5, 9]], 'the pointer slid as it was lifted');
  assert.deepEqual(landed((f) => { f.scroll(0, 80); f.send('pointerup', 80, 0); }), [[2, 6, 5, 9]], 'the page slid');
  assert.deepEqual(landed((f) => { f.scroll(0, 80); f.frame(); f.frame(); f.send('pointerup', 80, 0); }),
    [[2, 8, 5, 11]], 'the page slid, and the box went along on the next frame');
  const f = setup(true);
  f.start();
  f.send('pointerup', 80, 0);
  assert.deepEqual(f.commits.map(({ op }) => op.area), [[2, 6, 5, 9]], 'nothing was drawn yet: worked out once');
});

test('a drag is worked out once a frame, at the newest pointer', () => {
  const f = setup(true);
  f.start();
  let reads = 0;
  const left = () => [...f.ghosts][0].style.left;
  f.send('pointermove', 40, 0);
  const { style } = [...f.ghosts][0];
  [...f.ghosts][0].style = new Proxy(style, { set(on, key, value) { if (key === 'left') reads++;
    return Reflect.set(on, key, value); } });
  for (const x of [80, 120, 160, 200]) f.send('pointermove', x, 0);
  assert.deepEqual([reads, left()], [0, '173px'], 'the first move of a frame is drawn, the others wait');
  f.frame();
  assert.equal(reads, 0, 'the frame it was drawn for');
  f.frame();
  assert.deepEqual([reads, left()], [1, '333px'], 'then the newest, once');
  f.send('pointermove', 40, 0);
  assert.equal(reads, 1, 'that frame has its drawing');
  f.frame();
  assert.deepEqual([reads, left()], [2, '173px'], 'and the next one draws it');
  f.frame();
  f.send('pointermove', 80, 0);
  assert.deepEqual([reads, left()], [3, '213px'], 'the first move after a frame without one is drawn at once');
  f.pointer.cancel();
  f.frame();
  assert.equal(f.ghosts.size, 0);
});

test('a finger that swipes takes nothing, one that has rested carries, and a size handle needs no rest', () => {
  for (const [edge, rest, lifts] of [['', 30, false], ['', 150, true], ['se', 0, true]]) {
    const f = setup(), by = (ms) => ({ pointerType: 'touch', timeStamp: 1000 + ms });
    f.start(String(edge), by(0));
    f.send('pointermove', 2, 0, by(rest));
    assert.equal(f.capture(), 4, 'it can still be a tap');
    f.send('pointermove', 40, 0, by(rest));
    assert.deepEqual([f.ghosts.size, f.capture()], lifts ? [1, 4] : [0, undefined]);
    // Later on the same swipe doesn't take it either.
    f.send('pointermove', 40, 0, by(400));
    f.send('pointerup', 40, 0, by(410));
    assert.equal(f.commits.length, Number(lifts));
  }
});
