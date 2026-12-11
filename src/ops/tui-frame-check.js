// The Terminal frame check: reads a frame drawn by renderTuiFrame back into panes and compares each with what its block
// must show. Every row starts at the pane's one indent, so a pane's parts are told apart by what they say, not where
// they start: known words must match their expected wrapped rows, and unknown labels stop at a link, rule or list.
import { fieldPath } from '../model/binding.js';
import { readBands } from './tui-bands.js';
import { leads } from './tui-callout.js';
import { wrap } from './tui-cells.js';
import { actionLabel, paneDestination } from './tui-destination.js';
import { firstText } from './tui-detail.js';
import { listRows, paneList } from './tui-list.js';
import {
  ART, DESTINATION, FIGURE, IMAGE, INDENT, UNDERLINES, fieldRows, hang, headingRule, mediaMarker, validCols,
  validId,
} from './tui-rows.js';
import { hasText } from './tui-title.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('./tui-rows.js').FieldTitles} FieldTitles */
/** @typedef {{ id: string, type?: string, level?: unknown, fieldKey?: string | null, figure?: boolean,
 *   label?: string, alt?: string, detail?: readonly string[], destination?: string,
 *   list?: import('./tui-list.js').List }} ExpectedBlock */
/** @typedef {{ blocks: readonly ExpectedBlock[], focusId?: string, fields?: FieldTitles }} ExpectedSpec */

const UNDERLINE = new RegExp(`^[${UNDERLINES.join('')}]+$`, 'u');

/**
 * What a pane must show that its block states outright: its type, heading level, field, link destination and list.
 * The Terminal preview and the export add the label and figure they expect.
 * @param {import('./tui-render.js').TuiNode} pane @param {string} [sectionId]
 */
export function paneExpectation(pane, sectionId) {
  const { id, type, fieldKey, block } = pane;
  const destination = paneDestination(pane, sectionId);
  return { id, type, level: block?.level, fieldKey, destination, list: paneList(pane) };
}

/**
 * @param {string[]} rows @param {ExpectedBlock} block @param {number} cols the cells inside the pane's indent
 * @param {FieldTitles} [fields] @returns {Finding | undefined}
 */
function checkPane(rows, block, cols, fields) {
  const { id, type, level, fieldKey, figure, label, alt, detail, destination, list } = block;
  const finding = (/** @type {string} */ code, /** @type {string} */ message) => ({ code, path: id, message });
  if (rows.some((row) => row && !row.startsWith(INDENT)))
    return finding('indent', 'every row of a pane starts at the same indent');
  const shown = rows.map((row) => row.slice(INDENT.length));
  let index = 0;
  if (fieldKey) {
    for (const row of fieldRows(fieldKey, cols, fields)) {
      if (shown[index++] !== row) return finding('field', 'the block needs its exact field badge');
    }
  }
  const want = label === undefined ? undefined : actionLabel(type, firstText([label]));
  const matchRows = (/** @type {string[]} */ wanted) => wanted.every((row) => shown[index++] === row);
  const readMarker = () => {
    const lines = [shown[index++]];
    while (shown[index]?.startsWith(INDENT)) lines.push(shown[index++].slice(INDENT.length));
    return lines.join(' ');
  };
  const marker = [IMAGE, FIGURE].find((prefix) =>
    shown[index]?.startsWith(prefix) || shown[index] === prefix.trimEnd());
  const expectedMarker = type === undefined ? marker : mediaMarker(type);
  if (figure && ART.test(shown[index] ?? '')) {
    // The image's art comes first, above its caption, as Web draws it.
    while (ART.test(shown[index] ?? '')) index++;
  } else if (figure || alt !== undefined) {
    const description = alt === undefined ? undefined : firstText([alt]);
    const words = description === undefined && marker ? readMarker() : '';
    const valid = marker && marker === expectedMarker && (description === undefined
      ? words.endsWith(']') && hasText(words.slice(marker.length, -1))
      : description && matchRows(hang(marker + description + ']', cols)));
    if (!valid)
      return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  } else if (marker && want !== marker.trimEnd() && !want?.startsWith(marker)) {
    return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  }

  const [lead, between] = leads(type);
  const led = (/** @type {string | undefined} */ row) => row !== undefined && row !== between && row.startsWith(lead);
  const items = list ? listRows(list, cols) : [];
  const ends = (/** @type {number} */ at) => shown[at].startsWith(DESTINATION) || UNDERLINE.test(shown[at])
    || (items.length > 0 && shown[at] === items[0]);
  const fit = (/** @type {string} */ words) => wrap(words, cols - lead.length);
  const read = () => {
    const lines = [];
    while (led(shown[index]) && !ends(index)) lines.push(shown[index++].slice(lead.length));
    return lines;
  };
  const title = want === undefined ? read() : want ? fit(want) : [];
  if (want === undefined ? !hasText(title.join('')) : !matchRows(title.map((row) => lead + row))) {
    return finding('label', 'the pane needs its full label');
  }
  if (type === 'heading' && title.length && shown[index++] !== headingRule(level, title))
    return finding('heading', 'a heading needs the rule its level draws under it');
  if (destination ? !matchRows(hang(destination, cols, DESTINATION))
    : destination === '' && shown[index]?.startsWith(DESTINATION)) {
    return finding('destination', 'Link destination is missing or incomplete.');
  }
  if (destination === undefined && shown[index]?.startsWith(DESTINATION)) readMarker();
  const missingDetail = () => finding('detail',
    'the pane needs every part: a callout\'s title and body, a quote\'s attribution');
  let part = 0;
  while (shown[index] === between && led(shown[index + 1])) {
    index++;
    if (detail === undefined) read();
    else if (part >= detail.length || !matchRows(detail[part].split('\n')
      .flatMap((row) => fit(firstText([row])).map((line) => lead + line))))
      return missingDetail();
    part++;
  }
  if (detail && part !== detail.length) return missingDetail();
  if (items.some((row, i) => shown[index + i] !== row)) {
    return finding('list', 'the pane needs every list item, in order');
  }
  if (index + items.length < shown.length) {
    return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  }
}

/**
 * Return stable findings against independent expectations. Blocks are in pane order, with exact bindings. The focused
 * block's pane, and only it, has the heavy border. A figure needs its art or a visible fallback above its caption; a
 * heading needs its level's rule under it. An empty label expects no title row.
 * @param {string} text @param {number} cols @param {ExpectedSpec} expectedSpec @returns {Finding[]}
 */
export function validateTuiFrame(text, cols, expectedSpec) {
  const blocks = expectedSpec?.blocks;
  if (!Array.isArray(blocks) || [...blocks].some((block) => !validId(block?.id)
    || (block.fieldKey != null && !fieldPath(block.fieldKey))
    || (block.type !== undefined && typeof block.type !== 'string')
    || (block.figure !== undefined && typeof block.figure !== 'boolean')
    || (block.label !== undefined && typeof block.label !== 'string')
    || (block.alt !== undefined && typeof block.alt !== 'string')
    || (block.destination !== undefined && typeof block.destination !== 'string')
    || (block.list !== undefined && !Array.isArray(block.list?.items))
    || (block.detail !== undefined
      && !(Array.isArray(block.detail) && block.detail.every((words) => typeof words === 'string')))))
    return [{ code: 'spec', path: 'blocks', message: 'expected blocks need ids and valid marker expectations' }];
  const ids = new Set(blocks.map(({ id }) => id));
  const { focusId = blocks[0]?.id, fields } = expectedSpec;
  if (ids.size !== blocks.length || ((ids.size || focusId !== undefined) && !ids.has(focusId)))
    return [{ code: 'spec', path: 'focusId', message: 'expected blocks need unique ids and an existing focus target' }];
  if (!validCols(cols) || typeof text !== 'string' || !text)
    return [{ code: 'frame', path: 'lines', message: 'a terminal frame needs text and valid cols' }];

  /** @type {Finding[]} */ const findings = [];
  const panes = readBands(text, cols, (code, path, message) => findings.push({ code, path, message }));
  if (!panes) return findings;
  if (panes.length !== Math.max(1, blocks.length) || (!blocks.length && panes[0].rows.length))
    return [{ code: 'pane-count', path: 'blocks', message: 'the frame must contain exactly the expected panes' }];
  blocks.forEach((block, i) => {
    const finding = (block.id === focusId) !== panes[i].heavy
      ? { code: 'focus', path: block.id, message: 'only the active block\'s pane has the heavy focus border' }
      : checkPane(panes[i].rows, block, panes[i].cols - 4 - INDENT.length, fields);
    if (finding) findings.push(finding);
  });
  return findings;
}
