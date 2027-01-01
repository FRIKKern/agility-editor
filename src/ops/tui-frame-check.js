// The Terminal frame check: reads a frame drawn by renderTuiFrame back into panes and compares each with what its block
// must show. Every row starts at the pane's one indent, so a pane's parts are told apart by what they say, not where
// they start: known words must match their expected wrapped rows, and unknown labels stop at a link, rule or list.
// The spec and a pane node are read once per call as own data (tui-frame-check-read.js). Every built-in the check uses
// is taken at load and every loop is indexed, so a page that replaces a String, Array, RegExp or Set member, or plants
// an index on Array.prototype, changes no finding.
import { codePieces } from '../model/rich-text.js';
import { readBands } from './tui-bands.js';
import { leads } from './tui-callout.js';
import { codeRows, wrap } from './tui-cells.js';
import { actionLabel, paneDestination } from './tui-destination.js';
import { firstText } from './tui-detail.js';
import { listRows, paneList } from './tui-list.js';
import {
  ART, DESTINATION, FIGURE, IMAGE, INDENT, UNDERLINES, fieldRows, hang, headingRule, mediaMarker, validCols,
} from './tui-rows.js';
import { hasText } from './tui-title.js';
import { put, readPane, readSpec } from './tui-frame-check-read.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('./tui-rows.js').FieldTitles} FieldTitles */
/** @typedef {{ id: string, type?: string, level?: unknown, fieldKey?: string | null, figure?: boolean,
 *   label?: string, literal?: boolean, alt?: string, detail?: readonly string[], destination?: string,
 *   list?: import('./tui-list.js').List }} ExpectedBlock */
/** @typedef {{ blocks: readonly ExpectedBlock[], focusId?: string, fields?: FieldTitles }} ExpectedSpec */

const apply = Reflect.apply, hasOwn = Object.hasOwn, exec = RegExp.prototype.exec;
const startsWith = String.prototype.startsWith, endsWith = String.prototype.endsWith;
const sliceText = String.prototype.slice, findText = String.prototype.indexOf;
const UNDERLINE = new RegExp(`^[${UNDERLINES.join('')}]+$`, 'u');
const IMAGE_BARE = IMAGE.trimEnd(), FIGURE_BARE = FIGURE.trimEnd();

/** The list's own item at `at`, never one Array.prototype supplies.
 * @param {readonly unknown[]} list @param {number} at */
const item = (list, at) => at >= 0 && at < list.length && apply(hasOwn, undefined, [list, at]) ? list[at] : undefined;
/** @param {unknown} text @param {string} start */
const starts = (text, start) => typeof text === 'string' && apply(startsWith, text, [start]);
/** @param {unknown} text @param {RegExp} pattern */
const matches = (text, pattern) => typeof text === 'string' && apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {number} from @param {number} [to] */
const cut = (text, from, to) => apply(sliceText, text, to === undefined ? [from] : [from, to]);

/** The text's lines, split at each "\n" with no String member a page could replace. @param {string} text */
function lines(text) {
  /** @type {string[]} */ const found = [];
  for (let from = 0; ;) {
    const end = apply(findText, text, ['\n', from]);
    put(found, found.length, cut(text, from, end < 0 ? text.length : end));
    if (end < 0) return found;
    from = end + 1;
  }
}

/**
 * What a pane must show that its block states outright: its type, heading level, field, link destination and list.
 * The Terminal preview and the export add the label and figure they expect.
 * @param {import('./tui-render.js').TuiNode} pane @param {string} [sectionId]
 */
export function paneExpectation(pane, sectionId) {
  const node = /** @type {import('./tui-render.js').TuiNode} */ (/** @type {unknown} */ (readPane(pane)));
  const { id, type, fieldKey, block } = node;
  const destination = paneDestination(node, sectionId);
  const code = type === 'code' && codePieces(block);
  return { id, type, level: block?.level, fieldKey, destination, list: paneList(node), ...(code && { literal: true }) };
}

/**
 * @param {readonly string[]} rows @param {ExpectedBlock} block @param {number} cols the cells inside the pane's indent
 * @param {boolean} band @param {FieldTitles} [fields] @returns {Finding | undefined}
 */
function checkPane(rows, block, cols, band, fields) {
  const { id, type, level, fieldKey, figure, label, alt, detail, destination, list } = block;
  const finding = (/** @type {string} */ code, /** @type {string} */ message) => ({ code, path: id, message });
  /** @type {string[]} */ const shown = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = item(rows, i);
    if (typeof row === 'string' && row && !starts(row, INDENT))
      return finding('indent', 'every row of a pane starts at the same indent');
    put(shown, i, typeof row === 'string' ? cut(row, INDENT.length) : '');
  }
  const at = (/** @type {number} */ i) => /** @type {string | undefined} */ (item(shown, i));
  let index = 0;
  /** @param {readonly string[]} wanted */
  const matchRows = (wanted) => {
    for (let i = 0; i < wanted.length; i += 1) if (at(index++) !== wanted[i]) return false;
    return true;
  };
  if (fieldKey && !matchRows(fieldRows(fieldKey, cols, fields)))
    return finding('field', 'the block needs its exact field badge');
  if (type === 'code' && block.literal && label !== undefined) {
    return matchRows(codeRows(label, cols, band)) && index === shown.length ? undefined
      : finding('label', 'the pane needs its full code');
  }
  const want = label === undefined ? undefined : actionLabel(type, firstText([label]));
  const readMarker = () => {
    let words = at(index++) ?? '';
    while (starts(at(index), INDENT)) words += ' ' + cut(/** @type {string} */ (at(index++)), INDENT.length);
    return words;
  };
  const first = at(index);
  const marker = starts(first, IMAGE) || first === IMAGE_BARE ? IMAGE
    : starts(first, FIGURE) || first === FIGURE_BARE ? FIGURE : undefined;
  const expectedMarker = type === undefined ? marker : mediaMarker(type);
  if (figure && matches(first, ART)) {
    // The image's art comes first, above its caption, as Web draws it.
    while (matches(at(index), ART)) index++;
  } else if (figure || alt !== undefined) {
    const description = alt === undefined ? undefined : firstText([alt]);
    const words = description === undefined && marker ? readMarker() : '';
    const valid = marker && marker === expectedMarker && (description === undefined
      ? apply(endsWith, words, [']']) && hasText(cut(words, marker.length, -1))
      : description && matchRows(hang(marker + description + ']', cols)));
    if (!valid)
      return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  } else if (marker && want !== (marker === IMAGE ? IMAGE_BARE : FIGURE_BARE) && !starts(want, marker)) {
    return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  }

  const pair = leads(type), lead = pair[0], between = pair[1];
  const led = (/** @type {string | undefined} */ row) => row !== undefined && row !== between && starts(row, lead);
  const items = list ? listRows(list, cols) : [];
  const ends = (/** @type {number} */ i) => starts(at(i), DESTINATION) || matches(at(i), UNDERLINE)
    || (items.length > 0 && at(i) === items[0]);
  const fit = (/** @type {string} */ words) => wrap(words, cols - lead.length);
  const read = () => {
    /** @type {string[]} */ const found = [];
    while (led(at(index)) && !ends(index)) {
      put(found, found.length, cut(/** @type {string} */ (at(index++)), lead.length));
    }
    return found;
  };
  /** Each row led, as the pane draws it. @param {readonly string[]} words */
  const ledRows = (words) => {
    /** @type {string[]} */ const out = [];
    for (let i = 0; i < words.length; i += 1) put(out, i, lead + words[i]);
    return out;
  };
  /** The wrapped rows of a paragraph, quote or detail. @param {string} words */
  const partRows = (words) => {
    /** @type {string[]} */ const out = [];
    const parts = lines(words);
    for (let i = 0; i < parts.length; i += 1) {
      const fitted = fit(firstText([parts[i]]));
      for (let j = 0; j < fitted.length; j += 1) put(out, out.length, fitted[j] ? lead + fitted[j] : between);
    }
    return out;
  };
  const breaks = (type === 'paragraph' || type === 'quote') && want && apply(findText, label, ['\n']) >= 0;
  const title = want === undefined ? read() : want && !breaks ? fit(want) : [];
  let joined = '';
  for (let i = 0; i < title.length; i += 1) joined += title[i];
  const expected = breaks ? partRows(label) : ledRows(title);
  if (want === undefined ? !hasText(joined) : !matchRows(expected)) {
    return finding('label', 'the pane needs its full label');
  }
  if (type === 'heading' && title.length && at(index++) !== headingRule(level, title))
    return finding('heading', 'a heading needs the rule its level draws under it');
  if (destination ? !matchRows(hang(destination, cols, DESTINATION))
    : destination === '' && starts(at(index), DESTINATION)) {
    return finding('destination', 'Link destination is missing or incomplete.');
  }
  if (destination === undefined && starts(at(index), DESTINATION)) readMarker();
  const missingDetail = () => finding('detail',
    'the pane needs every part: a callout\'s title and body, a quote\'s attribution');
  let part = 0;
  while (at(index) === between && led(at(index + 1))) {
    index++;
    if (detail === undefined) read();
    else if (part >= detail.length || !matchRows(partRows(detail[part]))) return missingDetail();
    part++;
  }
  if (detail && part !== detail.length) return missingDetail();
  for (let i = 0; i < items.length; i += 1) {
    if (at(index + i) !== items[i]) return finding('list', 'the pane needs every list item, in order');
  }
  if (index + items.length < shown.length) {
    return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  }
}

/**
 * Return stable findings against independent expectations. Blocks are in pane order, with exact bindings. The focused
 * block's pane, and only it, has the heavy border. A figure needs its art or a visible fallback above its caption; a
 * heading needs its level's rule under it. An empty label expects no title row. The spec is read once as own data:
 * one that cannot be read is a spec finding, and nothing it inherits is expected.
 * @param {string} text @param {number} cols @param {ExpectedSpec} expectedSpec @returns {Finding[]}
 */
export function validateTuiFrame(text, cols, expectedSpec) {
  const spec = readSpec(expectedSpec);
  if (!spec)
    return [{ code: 'spec', path: 'blocks', message: 'expected blocks need ids and valid marker expectations' }];
  const { blocks, focusId } = spec, fields = /** @type {FieldTitles | undefined} */ (spec.fields);
  let unique = true, focused = false;
  for (let i = 0; i < blocks.length; i += 1) {
    if (blocks[i].id === focusId) focused = true;
    for (let j = 0; j < i; j += 1) if (blocks[j].id === blocks[i].id) unique = false;
  }
  if (!unique || ((blocks.length || focusId !== undefined) && !focused))
    return [{ code: 'spec', path: 'focusId', message: 'expected blocks need unique ids and an existing focus target' }];
  if (!validCols(cols) || typeof text !== 'string' || !text)
    return [{ code: 'frame', path: 'lines', message: 'a terminal frame needs text and valid cols' }];

  /** @type {Finding[]} */ const findings = [];
  const panes = readBands(text, cols, (code, path, message) => put(findings, findings.length, { code, path, message }));
  if (!panes) return findings;
  if (panes.length !== (blocks.length || 1) || (!blocks.length && panes[0].rows.length))
    return [{ code: 'pane-count', path: 'blocks', message: 'the frame must contain exactly the expected panes' }];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i], pane = panes[i];
    const finding = (block.id === focusId) !== pane.heavy
      ? { code: 'focus', path: block.id, message: 'only the active block\'s pane has the heavy focus border' }
      : checkPane(pane.rows, block, pane.cols - 4 - INDENT.length, pane.cols < cols, fields);
    if (finding) put(findings, findings.length, finding);
  }
  return findings;
}
