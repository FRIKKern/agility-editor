import { copyData, isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACES } from '../model/surface-id.js';
import { renderMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';

/** @typedef {import('../model/types.js').Finding} Finding */

const SHEET = TIER1_SURFACES.email.viewports[0].width;
const TABLE = '<table role="presentation" border="0" cellspacing="0" cellpadding="0"';
const ENTITIES = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' };

/** @param {string} code @param {string} path @param {string} message @returns {never} */
function refuse(code, path, message) {
  throw Object.assign(new TypeError(`${path}: ${message}`), { code, path });
}

/** @param {unknown} object @param {PropertyKey} key @param {unknown} [fallback] @returns {unknown} */
function own(object, key, fallback) {
  if (object === null || typeof object !== 'object') return fallback;
  const entry = Object.getOwnPropertyDescriptor(object, key);
  if (!entry) return fallback;
  if (!Object.hasOwn(entry, 'value')) refuse('mail-grid-data', String(key), 'expected an own data property');
  return entry.value === undefined ? fallback : entry.value;
}

/** @param {unknown} value @param {string} path */
function list(value, path) {
  const length = Array.isArray(value) ? own(value, 'length') : undefined;
  if (typeof length !== 'number' || !length) refuse('mail-grid-list', path, 'expected a nonempty list');
  const items = [];
  for (let index = 0; index < length; index++) {
    const item = own(value, index);
    if (item === undefined) refuse('mail-grid-list', `${path}[${index}]`, 'expected a dense list');
    items.push(item);
  }
  return items;
}

/** @param {unknown} value @param {string} path */
function idAt(value, path) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f-\x9f]/u.test(value))
    refuse('mail-grid-id', path, 'expected a nonempty id without control characters');
  return value;
}

/** @param {unknown} value @param {string} path */
const snapshot = (value, path) => copyData(value, path, (at, message) => refuse('mail-grid-data', at, message));

/** @template T @param {T} value @returns {T} */
function freezeData(value) {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freezeData);
    Object.freeze(value);
  }
  return value;
}

/** Infer columns from disjoint horizontal bands in the authored wide frame.
 * @param {unknown} section @param {string[]} ids
 */
function placedColumns(section, ids) {
  const fallback = [{ id: 'column-1', blockIds: ids }];
  const wide = own(own(own(section, 'layout'), 'frames'), 'wide');
  const tracks = own(wide, 'cols');
  if (typeof tracks !== 'number' || !Number.isSafeInteger(tracks) || tracks < 1 || tracks > SHEET) return fallback;
  const places = own(wide, 'places');
  const boxes = ids.map((id) => {
    const area = own(own(places, id), 'area');
    if (!Array.isArray(area) || own(area, 'length') !== 4) return;
    const coords = [own(area, 0), own(area, 1), own(area, 2), own(area, 3)];
    if (!coords.every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1)) return;
    const [top, left, bottom, right] = /** @type {number[]} */ (coords);
    if (bottom > top && right > left && right <= tracks + 1) return { id, top, left, right };
  });
  if (boxes.some((box) => !box)) return fallback;
  const bands = [];
  for (const box of boxes.sort((a, b) => a.left - b.left)) {
    const band = bands.at(-1);
    if (band && box.left < band.right) {
      band.right = Math.max(band.right, box.right);
      band.boxes.push(box);
    } else bands.push({ left: box.left, right: box.right, boxes: [box] });
  }
  if (bands.length === 1) return fallback;
  return bands.map(({ left, right, boxes }, index) => ({
    id: `column-${index + 1}`, span: right - left,
    blockIds: boxes.sort((a, b) => a.top - b.top || a.left - b.left).map(({ id }) => id),
  }));
}

/** @param {unknown} source @param {string[]} readingOrder */
function sizeColumns(source, readingOrder) {
  const declared = list(source, 'columns');
  if (declared.length > SHEET) refuse('mail-grid-columns', 'columns', 'each column needs at least one pixel');
  const remaining = new Set(readingOrder);
  const ids = new Set();
  const columns = declared.map((column, index) => {
    const path = `columns[${index}]`;
    const id = idAt(own(column, 'id'), `${path}.id`);
    if (ids.has(id)) refuse('mail-grid-column-id', `${path}.id`, 'column ids must be unique');
    ids.add(id);
    const span = own(column, 'span', 1);
    if (typeof span !== 'number' || !Number.isSafeInteger(span) || span < 1 || span > SHEET)
      refuse('mail-grid-span', `${path}.span`, 'expected a whole span from 1 to the sheet width');
    const blockIds = list(own(column, 'blockIds'), `${path}.blockIds`).map((value, at) => {
      const block = idAt(value, `${path}.blockIds[${at}]`);
      if (!remaining.delete(block))
        refuse('mail-grid-block', `${path}.blockIds[${at}]`, 'each block must belong to exactly one column');
      return block;
    });
    return { id, blockIds, span };
  });
  if (remaining.size) refuse('mail-grid-block', 'columns', 'every section block needs a column');
  const total = columns.reduce((sum, column) => sum + column.span, 0);
  let pixels = 0, spans = 0;
  return columns.map((column, index) => {
    spans += column.span;
    const edge = Math.floor(SHEET * spans / total);
    const next = Math.min(SHEET - (columns.length - index - 1), Math.max(pixels + 1, edge));
    const width = next - pixels;
    pixels = next;
    return { ...column, width };
  });
}

/** @param {unknown} section @param {unknown} options @param {boolean} infer */
function plan(section, options, infer) {
  const requested = own(options, 'surface', 'email');
  const surface = isTier1Surface(requested) ? normalizeSurfaceId(requested) : undefined;
  if (surface !== 'email') refuse('mail-grid-surface', 'surface', 'expected the Email surface');
  const id = idAt(own(section, 'id'), 'id');
  const blocks = list(own(section, 'blocks'), 'blocks');
  const readingOrder = blocks.map((block, index) => idAt(own(block, 'id'), `blocks[${index}].id`));
  if (new Set(readingOrder).size !== readingOrder.length) refuse('mail-grid-id', 'blocks', 'block ids must be unique');
  const direction = own(options, 'direction', 'ltr');
  if (direction !== 'ltr' && direction !== 'rtl') refuse('mail-grid-direction', 'direction', 'expected ltr or rtl');
  const stackOrder = own(options, 'stackOrder', direction === 'ltr' ? 'left-to-right' : 'right-to-left');
  if (stackOrder !== 'left-to-right' && stackOrder !== 'right-to-left')
    refuse('mail-grid-stack', 'stackOrder', 'expected left-to-right or right-to-left');
  const declared = own(options, 'columns');
  const columns = sizeColumns(infer && declared === undefined ? placedColumns(section, readingOrder) : declared,
    readingOrder);
  return { surface, id, width: SHEET, direction, stackOrder, readingOrder, columns, blocks };
}

/** Build an Email grid for a Universal Block section. Columns are declared in physical left-to-right order.
 * Each column names its blocks in reading order and can supply a relative span. Omit columns to infer bands
 * from wide placement, with a single canonical stack as the fallback. Direction sets the default stack order.
 * @param {unknown} section @param {unknown} [options] Supports surface, columns, direction, stackOrder, doc and schema.
 */
export function buildMailTableGrid(section, options = {}) {
  if (own(section, 'type') !== 'section') refuse('mail-grid-section', 'type', 'expected a Universal Block section');
  if (!isDataRecord(options)) refuse('mail-grid-options', 'options', 'expected a plain object');
  const grid = plan(section, options, true);
  const doc = own(options, 'doc');
  const schema = own(options, 'schema');
  return freezeData({ ...grid, blocks: snapshot(grid.blocks, 'blocks'),
    ...(doc !== undefined && { doc: snapshot(doc, 'doc') }),
    ...(schema !== undefined && { schema: snapshot(schema, 'schema') }) });
}

/** @param {ReturnType<typeof plan>} grid */
function orderedColumns({ columns, stackOrder }) {
  return stackOrder === 'right-to-left' ? columns.toReversed() : columns;
}

/** @param {ReturnType<typeof plan>} grid */
function audit(grid) {
  const { surface, readingOrder } = grid;
  const mobileOrder = orderedColumns(grid).flatMap(({ blockIds }) => blockIds);
  const mismatch = readingOrder.findIndex((id, index) => id !== mobileOrder[index]);
  /** @type {Finding[]} */
  const findings = mismatch < 0 ? [] : [{ code: 'mail-stack-order', path: `mobileOrder[${mismatch}]`,
    message: 'Mobile column order differs from the canonical section reading order' }];
  return { surface, ok: !findings.length, readingOrder, mobileOrder, findings };
}

/** Compare the emitted mobile block sequence with the Universal Block section's source order.
 * @param {unknown} grid
 */
export function auditMailColumnStack(grid) {
  return freezeData(audit(plan(grid, grid, false)));
}

/** @param {string} value */
const escapeAttr = (value) => value.replace(/[<>&"']/g, (char) => ENTITIES[char]);

/** Serialize one fluid Email table with MSO ghost cells. Refuses a mobile stack that changes reading order.
 * @param {unknown} grid
 */
export function serializeMailGridHtml(grid) {
  const planned = plan(grid, grid, false);
  const { id, direction, stackOrder, width, blocks } = planned;
  const failure = audit(planned).findings[0];
  if (failure) refuse(failure.code, failure.path, failure.message);
  const context = /** @type {Parameters<typeof transformWebToMail>[1]} */ ({
    doc: own(grid, 'doc'), schema: own(grid, 'schema'),
  });
  const mail = transformWebToMail({ type: 'section', id, blocks }, context);
  const nodes = new Map(mail.chunks.flatMap(({ nodes }) => nodes.map((node) => [node.id, node])));
  const rowDir = stackOrder === 'left-to-right' ? 'ltr' : 'rtl';
  const align = direction === 'ltr' ? 'left' : 'right';
  // Only fixed tokens and computed pixel widths enter the MSO comments. Caller text stays in the shared markup.
  const ghost = `<!--[if mso]>${TABLE} align="center" width="${width}" dir="${rowDir}"><tr><![endif]-->`;
  const columns = orderedColumns(planned).map(({ id, width, blockIds }) => {
    const content = renderMailHtml(blockIds.map((blockId) => nodes.get(blockId)));
    // Below the sheet width the cap grows to fill the row. Older clients wrap with the fixed cap.
    const cap = `max-width:${width}px;max-width:max(${width}px,calc((${SHEET}px - 100%) * ${SHEET}));`;
    return `<!--[if mso]><td width="${width}" valign="top"><![endif]-->` +
      `<div class="mail-grid-column" data-column-id="${escapeAttr(id)}" dir="${direction}" ` +
      `style="display:inline-block;width:100%;${cap}vertical-align:top;` +
      `font-size:16px;text-align:${align};">${content}</div><!--[if mso]></td><![endif]-->`;
  }).join('');
  return `${TABLE} align="center" width="100%" data-surface="email" ` +
    `data-section-id="${escapeAttr(id)}" style="width:100%;max-width:${width}px;"><tbody><tr>` +
    `<td dir="${rowDir}" align="center" style="font-size:0;">${ghost}${columns}` +
    '<!--[if mso]></tr></table><![endif]--></td></tr></tbody></table>';
}
