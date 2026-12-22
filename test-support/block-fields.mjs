// Blocks with one content field filled, made from the table in src/model/block-fields.js. Used by old-types-fields.
import { fieldsOfType, KNOWN_TYPES } from '../src/model/block-fields.js';

const PICTURE = 'https://example.com/a.png', LINK = 'https://example.com/x';
/** What a type needs before a surface draws it at all. @type {Record<string, object>} */
const BASE = { action: { href: LINK, label: 'Go' }, link: { href: LINK, label: 'Go' },
  button: { href: LINK, label: 'Go' }, image: { src: PICTURE }, figure: { src: PICTURE }, media: { src: PICTURE },
  video: { src: 'https://example.com/a.mp4' }, embed: { target: LINK }, audio: { src: 'https://example.com/a.mp3' },
  chart: { series: [{ label: 'S', points: [1] }] }, duel: { rows: [{ label: 'R', valueA: '1', valueB: '2' }] },
  table: { rows: [['Cell']] } };
const LISTS = ['items', 'notes', 'tabs', 'columns', 'steps', 'rows', 'nodes', 'bars', 'series', 'params', 'questions',
  'options', 'points', 'cells', 'xLabels', 'head', 'header'];

/** @param {any} shape @param {string[]} [at] @returns {string[][]} */
const paths = (shape, at = []) => Object.entries(shape).flatMap(([name, kind]) =>
  kind === 'setting' || kind === 'name' ? []
    : typeof kind === 'string' ? [[...at, name]] : paths(kind, [...at, name]));

/** @param {string} type @param {string[]} path @param {string} words */
function filled(type, path, words) {
  const last = path.at(-1), text = [{ type: 'paragraph', text: words }];
  const held = last === 'blocks' || last === 'children' || (last === 'body' && path.includes('slots'))
    || (last === 'content' && type === 'doc');
  let value = /** @type {any} */ (held ? text : LISTS.includes(last) ? [words] : words);
  for (let i = path.length - 1; i > 0; i--) {
    const holder = path[i - 1], row = { [path[i]]: value };
    if (holder === 'media' || type === 'gallery') row.src = PICTURE;
    if (holder === 'action') row.href = LINK;
    const cell = type === 'table' && path[i] !== 'cells', bare = type === 'table' && !cell && holder !== 'rows';
    value = !LISTS.includes(holder) || bare ? row : cell && holder === 'rows' ? [[row]] : [row];
  }
  const block = { type, ...BASE[type], [path[0]]: value };
  if (type === 'table' && path[0] === 'content') delete block.rows;
  return block;
}

/** Each content field of each known type, and a block that has it. @param {string} words
 * @returns {{ type: string, field: string, block: any }[]} */
export const contentFields = (words) => KNOWN_TYPES.flatMap((type) => paths(fieldsOfType(type)).map((path) =>
  ({ type, field: path.join('.'), block: filled(type, path, words) })));
