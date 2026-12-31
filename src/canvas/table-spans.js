// PortableDoc counts from the first body row. Keep the original columns until all spans agree.
import { put } from './page-render-catalog-read.js';

const integer = Number.isSafeInteger, create = Object.create;

/** @param {import('./catalog-tree.js').Part[][]} grid @param {readonly unknown[]} spans
 * @param {import('./page-render-catalog-read.js').Reader} read */
export function mergeCells(grid, spans, read) {
  const taken = create(null);
  let room = 0;
  for (let r = 0; r < grid.length; r++) room += 2 * grid[r].length;
  for (let i = 0; i < spans.length; i++) {
    const { row, col, rowspan: h = 1, colspan: w = 1 } = /** @type {Record<string, number>} */ (read(spans[i]).data);
    if (!integer(row) || !integer(col) || !integer(h) || !integer(w) || row < 0 || col < 0
      || h < 1 || w < 1 || h > 65534 || w > 1000 || h * w === 1 || row + h > grid.length
      || col + w > grid[row].length) continue;
    // Allow overlaps, but stop if the spans would visit more than twice as many cells as exist.
    if ((room -= h * w) < 0) return;
    const span = { row, col, h, w, ok: true };
    for (let r = row; r < row + h; r++) {
      if (col + w > grid[r].length) { span.ok = false; break; }
      for (let j = col; j < col + w; j++) {
        const key = r + ':' + j, cell = grid[r][j];
        if (taken[key]) taken[key].ok = span.ok = false;
        if ((r !== row || j !== col) && (cell.text || cell.children.length)) span.ok = false;
        taken[key] = span;
      }
    }
  }
  for (let r = 0; r < grid.length; r++) {
    const cells = grid[r];
    let kept = 0;
    for (let j = 0; j < cells.length; j++) {
      const span = taken[r + ':' + j], cell = cells[j];
      if (span?.ok) {
        if (span.row !== r || span.col !== j) continue;
        if (span.h > 1) put(cell.attrs, cell.attrs.length, ['rowspan', '' + span.h]);
        if (span.w > 1) put(cell.attrs, cell.attrs.length, ['colspan', '' + span.w]);
      }
      cells[kept++] = cell;
    }
    cells.length = kept;
  }
}
