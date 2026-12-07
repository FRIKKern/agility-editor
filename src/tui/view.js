import { paint, setCell, text, truncate, widthOf, wrap } from 'tui';
import { blockText } from './bindings.js';
import { styleOf } from './palette.js';
import { fieldLabel, halfCell, PART, WIDTHS } from './project.js';

/** @typedef {import('tui').Frame} Frame */
/** @typedef {import('tui').Rect} Rect */
/** @typedef {ReturnType<typeof import('./palette.js').paletteFor>} Palette */
/** @typedef {ReturnType<typeof import('./project.js').rasterize>} Raster */

export function viewRects(/** @type {Rect} */ rect) {
  const side = Math.min(36, Math.max(25, Math.round(rect.columns * 0.3)));
  const body = { y: 4, rows: Math.max(0, rect.rows - 7) };
  if (rect.columns < 48 || rect.rows < 21) return null;
  return {
    stage: { ...body, x: 1, columns: rect.columns - side - 3 },
    inspector: { ...body, x: rect.columns - side - 1, columns: side },
  };
}

/** @param {Frame} frame @param {Palette} p @param {number} width @param {string} title */
export function drawHeader(frame, p, width, title) {
  paint(frame, frame.rect, styleOf(p.ink, p.workspace));
  const { columns } = frame.rect;
  paint(frame, { x: 0, y: 0, columns, rows: 3 }, styleOf(p.ink, p.panel));
  text(frame, 2, 0, 'AGILITY  /  EDITOR', styleOf(p.ink, p.panel, true));
  if (columns > 50) {
    const label = truncate(title, columns - 25);
    text(frame, columns - widthOf(label) - 2, 0, label, styleOf(p.muted, p.panel));
  }
  if (columns >= 56) text(frame, 2, 2, 'Viewport', styleOf(p.muted, p.panel));
  let x = columns >= 56 ? 13 : 1;
  return WIDTHS.map((preset, i) => {
    const label = ` ${i + 1}·${preset} `;
    const active = width === preset;
    text(frame, x, 2, label, styleOf(active ? p.sheet : p.ink, active ? p.ring : p.raised, active));
    const button = { width: preset, left: x, right: x + widthOf(label) };
    x = button.right + 1;
    return button;
  });
}

/**
 * @param {Frame} frame @param {Palette} p
 * @param {{ name: string, width: number, selected: string | null, undo: number, redo: number,
 *   pinned: boolean, preview: boolean, message: string }} status
 */
export function drawStatus(frame, p, { name, width, selected, undo, redo, pinned, preview, message }) {
  const { rows, columns } = frame.rect;
  const base = styleOf(p.ink, p.panel);
  paint(frame, { x: 0, y: rows - 3, columns, rows: 3 }, base);
  const parity = preview ? 'Parity: preview' : 'Parity: shared geometry';
  const tail = `Undo ${undo}  ·  Redo ${redo}  |  ${parity}`;
  if (columns >= 85) {
    const room = columns - 2 - widthOf(tail);
    text(frame, 2, rows - 3, truncate(`${name} / ${width}px  |  Selected: ${selected ?? '—'}`, room - 4), base);
    text(frame, room, rows - 3, tail, styleOf(preview ? p.link : p.proof, p.panel));
  } else {
    text(frame, 2, rows - 3, `${name} / ${width}px  |  Undo ${undo}  |  ${parity}`, base);
    text(frame, 2, rows - 2, truncate(`Selected: ${selected ?? '—'}  |  Redo ${redo}`, columns - 4), base);
  }
  if (message) text(frame, 2, rows - 1, truncate(message, columns - 4), styleOf(p.alert, p.panel));
  else if (columns >= 95) text(frame, 2, rows - 1,
    'Tab Select  ·  Arrows Move  ·  Shift+Arrows Resize  ·  Ctrl+Z/Y  ·  PgUp/PgDn Scroll  ·  q Quit',
    styleOf(p.muted, p.panel));
  else text(frame, 2, rows - 1, truncate('Tab Select · Arrows Move · Shift Resize · Ctrl+Z/Y · q Quit', columns - 4),
    styleOf(p.muted, p.panel));
  if (columns >= 124) text(frame, columns - 18, rows - 1, pinned ? 'PINNED FRAME' : 'DERIVED FRAME',
    styleOf(p.muted, p.panel));
}

/** @param {Frame} frame @param {Rect} stage @param {Raster} raster @param {number} columns @param {Palette} p */
export function drawStage(frame, stage, raster, columns, p) {
  paint(frame, stage, styleOf(p.ink, p.panel));
  const right = stage.x + stage.columns;
  const label = `CANVAS  /  ${columns} COLUMNS`;
  text(frame, stage.x + 2, stage.y, label, styleOf(p.muted, p.panel, true));
  text(frame, right - 12, stage.y, raster.scroll ? `ROW ${raster.scroll + 1}` : 'DRAG TO EDIT',
    styleOf(p.muted, p.panel));
  const x0 = stage.x + Math.floor((stage.columns - raster.width) / 2);
  const y0 = stage.y + 2;
  const clip = { x: x0, y: y0, columns: raster.width, rows: raster.height };
  const shades = [p.sheet, p.raised, p.edge, p.ring, p.selected];
  // Each foreground/background pair is interned once by tui.
  const styles = shades.map((ink) => shades.map((ground) => frame.styles.style(styleOf(ink, ground))));
  for (let y = 0; y < raster.height; y++) {
    for (let x = 0; x < raster.width; x++) {
      const { glyph, ink, ground } = halfCell(raster, x, y);
      setCell(frame.cells, x0 + x, y0 + y, glyph.codePointAt(0), styles[ink][ground]);
    }
  }
  for (const { box, index } of raster.order) {
    drawBlockText(frame, clip, raster, p, box, index + 1);
  }
  const active = raster.order.find(({ box }) => box.active)?.box;
  for (const handle of active?.handles ?? []) {
    text(frame, x0 + handle.x, y0 + handle.y - raster.scroll, '▪', styleOf(p.sheet, p.ring, true), clip);
  }
  return { x: x0, y: y0, scroll: raster.scroll };
}

/**
 * Fit text only into whole cells owned by this box so overlaps don't paint over a higher layer.
 * @param {Raster} raster @param {number} owner @param {number} y @param {number} left @param {number} right
 */
function contentSpan({ roles, owners, width }, owner, y, left, right) {
  let start = left;
  let best = { x: left, columns: 0 };
  const row = y * 2 * width;
  for (let x = left; x <= right; x++) {
    const i = row + x;
    if (x < right && owners[i] === owner && owners[i + width] === owner &&
      (roles[i] === PART.fill || roles[i] === PART.selectedFill) && roles[i] === roles[i + width]) continue;
    if (x - start > best.columns) best = { x: start, columns: x - start };
    start = x + 1;
  }
  return best;
}

/** @param {Frame} frame @param {Rect} clip @param {Raster} raster @param {Palette} p
 * @param {Raster['order'][number]['box']} box @param {number} owner */
function drawBlockText(frame, clip, raster, p, box, owner) {
  const { bounds, block, active, field } = box;
  const { left, right, top, bottom } = bounds;
  const first = Math.ceil((top + 1) / 2) - raster.scroll;
  const end = Math.floor((bottom - 1) / 2) - raster.scroll;
  const ground = active ? p.selected : p.raised;
  const padding = right - left > 5 ? 2 : 1;
  const span = (/** @type {number} */ row) => contentSpan(raster, owner, row, left + padding, right - padding);
  /** @param {number} row @param {string} value @param {ReturnType<typeof styleOf>} style */
  const write = (row, value, style) => {
    if (row < 0 || row >= raster.height) return;
    const { x, columns } = span(row);
    text(frame, clip.x + x, clip.y + row, truncate(value, columns), style, clip);
  };
  const lines = wrap(blockText(block).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' '),
    Math.max(1, right - left - padding * 2));
  for (let row = Math.max(first, 0); row < Math.min(end, raster.height, first + lines.length); row++) {
    if (field && row === end - 1 && end - first > 1) break;
    write(row, lines[row - first], styleOf(p.ink, ground, block.type === 'heading'));
  }
  if (field && end - first > 1) write(end - 1, ` <-> ${fieldLabel(field)} `, styleOf(p.link, p.pill));
}
