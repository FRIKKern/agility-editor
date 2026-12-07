import { matchesShortcut, runApp, text } from 'tui';
import { isArrow, placeOpFor } from '../core/keys/lift.js';
import { createStack } from '../history/stack.js';
import { validateSection } from '../model/place.js';
import { applyOp } from '../ops/place.js';
import { localBindings } from './bindings.js';
import { createInspector } from './inspector.js';
import { paletteFor, styleOf } from './palette.js';
import { startPointer } from './pointer.js';
import { gridMetrics, hitTest, projectFrame, rasterize, resolveFrame, WIDTHS } from './project.js';
import { drawHeader, drawStage, drawStatus, viewRects } from './view.js';

/** @typedef {import('tui').Frame} Frame */
/** @typedef {import('tui').Key} Key */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./bindings.js').State} State */
/** @typedef {import('./bindings.js').BindingAdapter} BindingAdapter */
/** @typedef {import('../ops/place.js').ArrangeOp} ArrangeOp */
/** @typedef {ArrangeOp | import('./bindings.js').Bind | (() => import('./bindings.js').Add)} Edit */

/**
 * Build the tui app options and expose immutable snapshots for an embedding host.
 * @param {Section} section
 * @param {{ width?: number, selected?: string, scheme?: 'light' | 'dark', schema?: State['schema'], doc?: State['doc'],
 *   binding?: BindingAdapter, metrics?: typeof gridMetrics, quit?: () => void }} [options]
 */
export function createEditor(section, options = {}) {
  let { width = 1440, selected = null } = options;
  const { scheme, schema = { type: 'document', fields: [] }, doc = {},
    binding = localBindings, metrics = gridMetrics, quit = () => {} } = options;
  const findings = validateSection(section);
  if (findings.length) throw new Error(findings[0].message);
  if (!WIDTHS.includes(width)) throw new Error('Choose a viewport preset');
  /** @type {State} */ let state = structuredClone({ section, schema, doc });
  if (!section.blocks.some(({ id }) => id === selected)) selected = null;
  let message = '', scroll = 0, reveal = false, dimensions = '';
  /** @type {ReturnType<typeof startPointer> | null} */ let pointer = null;
  /** @type {ReturnType<typeof drawHeader>} */ let presets = [];
  /** @type {{ raster: ReturnType<typeof rasterize>, origin: ReturnType<typeof drawStage>,
   *   projection: ReturnType<typeof projectFrame> } | null} */ let canvas = null;
  const palette = paletteFor(scheme);
  const history = createStack({
    /** @param {State} current */
    apply(current, op) {
      if (op.op === 'place' || op.op === 'pin-frame') {
        const arranged = applyOp(current.section, op);
        return { section: { ...current, section: arranged.section }, inverse: arranged.inverse };
      }
      const bound = binding.apply(current, op);
      return { section: bound.state, inverse: bound.inverse };
    },
  });
  const inspector = createInspector(commit);
  const selection = () => selected ? { section: state.section.id, ids: [selected] } : null;
  const active = () => resolveFrame(state.section, width);

  function select(/** @type {string | null} */ id, show = true) {
    pointer = null;
    if (id !== selected) inspector.close();
    selected = id;
    history.select(selection());
    reveal = show;
    message = '';
  }

  /** @param {string} label @param {Edit} op */
  function commit(label, op) {
    try {
      const change = typeof op === 'function' ? op() : op;
      const sel = selection();
      state = history.gesture(state, label, [change], { before: sel, after: sel }).section;
      message = '';
      return true;
    } catch (err) {
      message = err instanceof Error ? err.message : 'Edit refused';
      return false;
    }
  }

  function take(/** @type {'undo' | 'redo'} */ side) {
    pointer = null;
    inspector.close();
    const result = history[side](state);
    if (!result) return true;
    state = result.section;
    if (result.selection !== undefined) select(result.selection?.ids[0] ?? null);
    return true;
  }

  function switchWidth(/** @type {number} */ next) {
    if (width === next) return;
    width = next;
    pointer = null;
    inspector.close();
    scroll = 0;
    reveal = true;
    message = '';
  }

  function cycle(/** @type {boolean} */ back) {
    const blocks = state.section.blocks;
    if (!blocks.length) return;
    const index = blocks.findIndex(({ id }) => id === selected);
    const base = index === -1 && back ? 0 : index;
    select(blocks[(base + (back ? -1 : 1) + blocks.length) % blocks.length].id);
  }

  /** @param {Key} key */
  function mouse(key) {
    const event = key.mouse;
    const { action, button, x, y } = event;
    const dragging = pointer !== null;
    if (pointer && action === 'release') {
      if (button !== 'left' && button !== 'none') return false;
      pointer.update({ ...event, shift: key.shift, alt: key.alt });
      const op = pointer.finish();
      const label = pointer.label;
      pointer = null;
      if (op) commit(label, op);
      return true;
    }
    if (pointer && action === 'drag') {
      pointer.update({ ...event, shift: key.shift, alt: key.alt });
      return true;
    }
    if (!canvas) return false;
    const { raster, origin, projection } = canvas;
    const localX = x - origin.x, localY = y - origin.y;
    const inSheet = localX >= 0 && localX < raster.width && localY >= 0 && localY < raster.height;
    if (action.startsWith('scroll-')) {
      pointer = null;
      if (!inSheet || (action !== 'scroll-up' && action !== 'scroll-down')) return dragging;
      scroll += action === 'scroll-up' ? -3 : 3;
      return true;
    }
    if (action !== 'press' || button !== 'left') return false;
    pointer = null;
    const preset = y === 2 && presets.find(({ left, right }) => x >= left && x < right);
    if (preset) return switchWidth(preset.width), true;
    if (inspector.click(x, y)) return true;
    if (!inSheet) return dragging;
    const hit = hitTest(raster, localX, localY);
    select(hit?.box.block.id ?? null, false);
    if (hit?.box.placed) pointer = startPointer(state.section, active(), projection, hit, event, origin);
    return true;
  }

  /** @param {Key} key @param {Frame} [frame] */
  function keys(key, frame) {
    if (key.mouse) return mouse(key);
    if (pointer) {
      pointer = null;
      if (key.name === 'escape') return true;
      frame?.redraw();
    }
    const block = state.section.blocks.find(({ id }) => id === selected);
    if (inspector.key(key, state, block && binding.projectBlock(block, state.doc))) return true;
    if (matchesShortcut(key, 'q') && key.alone) return quit(), true;
    if (matchesShortcut(key, 'ctrl+z')) return take('undo');
    if (matchesShortcut(key, 'ctrl+y') || matchesShortcut(key, 'ctrl+shift+z')) return take('redo');
    if (key.ctrl || key.alt) return false;
    if (key.name === 'escape') return select(null), true;
    if (key.name === 'tab') return cycle(key.shift), true;
    if (key.name === 'pageup' || key.name === 'pagedown') {
      const page = Math.max(1, (canvas?.raster.height ?? 1) - 1);
      scroll += key.name === 'pageup' ? -page : page;
      return true;
    }
    if (key.name === 'char' && /^[1-5]$/.test(key.text)) return switchWidth(WIDTHS[Number(key.text) - 1]), true;
    const arrow = `Arrow${key.name[0].toUpperCase()}${key.name.slice(1)}`;
    if (!selected || !isArrow(arrow)) return false;
    const resolved = active();
    const op = placeOpFor(state.section, { id: selected, frame: resolved.name }, { key: arrow, shiftKey: key.shift },
      () => resolved.places);
    if (op && commit(key.shift ? 'Resized element' : 'Moved element', /** @type {ArrangeOp} */ (op))) reveal = true;
    return true;
  }

  /** @param {Frame} frame */
  function view(frame) {
    const size = `${frame.rect.columns}:${frame.rect.rows}`;
    if (size !== dimensions) {
      pointer = null;
      dimensions = size;
    }
    const rects = viewRects(frame.rect);
    presets = drawHeader(frame, palette, width, state.section.id);
    if (!rects) {
      canvas = null;
      text(frame, 2, 5, 'Enlarge the terminal to edit', styleOf(palette.muted, palette.workspace));
      return;
    }
    const resolved = active();
    const blocks = state.section.blocks.map((block) => binding.projectBlock(block, state.doc));
    const grid = metrics(state.section.layout.grid);
    const projection = projectFrame(resolved, blocks, width, rects.stage.columns - 4, grid, selected, pointer?.preview);
    const height = rects.stage.rows - 3;
    const box = projection.boxes.find((entry) => entry.active);
    if (reveal && box) {
      const { top, bottom } = box.bounds;
      const row = Math.floor(top / 2), end = Math.ceil(bottom / 2);
      if (row < scroll || end - row > height) scroll = row;
      else if (end > scroll + height) scroll = end - height;
    }
    reveal = false;
    scroll = Math.max(0, Math.min(scroll, projection.rows - height));
    const raster = rasterize(projection, height, scroll);
    const origin = drawStage(frame, rects.stage, raster, resolved.frame.cols, palette);
    canvas = { raster, origin, projection };
    inspector.draw(frame, rects.inspector, palette, state, box);
    drawStatus(frame, palette, { name: resolved.name, width, selected, undo: history.steps().length,
      redo: history.steps('redo').length, pinned: resolved.pinned, preview: Boolean(pointer), message });
  }

  return { view, keys, mouse: true, snapshot: () => structuredClone(state) };
}

/** @param {Section} section @param {Parameters<typeof createEditor>[1]} [options] */
export function runEditor(section, options) {
  const editor = createEditor(section, { ...options, quit: () => runtime.stop() });
  const runtime = runApp(editor);
  return { ...runtime, snapshot: editor.snapshot };
}
