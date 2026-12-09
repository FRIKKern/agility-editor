// The Terminal frame check: reads a frame drawn by renderTuiFrame back into panes and compares each with what its block
// must show. Every row starts at the pane's one indent, so a pane's parts are told apart by what they say, not where
// they start: a known label is read until it is spelled out, and an unknown one stops at a link, a rule or the list.
import { fieldPath } from '../model/binding.js';
import { leads } from './tui-callout.js';
import { CONTROLS, width } from './tui-cells.js';
import { actionLabel, paneDestination } from './tui-destination.js';
import { firstText } from './tui-detail.js';
import { listRows, paneList } from './tui-list.js';
import { ART, DESTINATION, FIGURE, INDENT, fieldRows, headingRule, validCols, validId } from './tui-rows.js';
import { hasText } from './tui-title.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('./tui-rows.js').FieldTitles} FieldTitles */
/** @typedef {{ id: string, type?: string, level?: unknown, fieldKey?: string | null, figure?: boolean,
 *   label?: string, alt?: string, detail?: readonly string[], destination?: string,
 *   list?: import('./tui-list.js').List }} ExpectedBlock */
/** @typedef {{ blocks: readonly ExpectedBlock[], focusId?: string, fields?: FieldTitles }} ExpectedSpec */
/** @typedef {{ rows: string[], heavy: boolean }} Pane */

const LIGHT = { top: /^┌─+┐$/u, bottom: /^└─+┘$/u, side: '│' };
const HEAVY = { top: /^┏━+┓$/u, bottom: /^┗━+┛$/u, side: '┃' };
const UNDERLINE = /^[═─┄]+$/u;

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

/** @param {string} text @param {number} cols @param {(code: string, path: string, message: string) => void} add */
function readPanes(text, cols, add) {
  /** @type {Pane[]} */ const panes = [];
  /** @type {string[] | undefined} */ let pane;
  let border = LIGHT;
  for (const [index, line] of text.split('\n').entries()) {
    const path = `lines[${index}]`;
    if (CONTROLS.test(line) || width(line) !== cols) {
      add('line-width', path, 'a pane line must occupy the requested cells and contain printable text');
      return;
    }
    const opened = pane ? undefined : [LIGHT, HEAVY].find(({ top }) => top.test(line));
    if (opened) {
      border = opened;
      pane = [];
    } else if (pane && border.bottom.test(line)) {
      panes.push({ rows: pane, heavy: border === HEAVY });
      pane = undefined;
    } else if (pane && line.startsWith(`${border.side} `) && line.endsWith(` ${border.side}`)) {
      pane.push(line.slice(2, -2).trimEnd());
    } else {
      add('pane-border', path, 'a pane line is missing its border');
      return;
    }
  }
  if (pane) add('pane-border', 'lines', 'a pane is missing its closing border');
  else return panes;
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
  const marker = () => {
    let words = shown[index++];
    while (shown[index]?.startsWith(INDENT)) words += shown[index++].slice(INDENT.length);
    return words;
  };
  if (figure && ART.test(shown[index] ?? '')) {
    // The image's art comes first, above its caption, as Web draws it.
    while (ART.test(shown[index] ?? '')) index++;
  } else if (figure || alt !== undefined) {
    // The image's stand-in comes first, above its caption, as Web draws it.
    const words = shown[index]?.startsWith(FIGURE) ? marker() : '', description = words.slice(FIGURE.length, -1);
    if (!words.endsWith(']') || !hasText(description) || (alt !== undefined && description !== firstText([alt])))
      return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  } else if (shown[index]?.startsWith(FIGURE) && !want?.startsWith(FIGURE)) {
    return finding('pane-content', 'the pane has an unexpected marker or an invalid figure fallback');
  }

  const [lead, between] = leads(type);
  const led = (/** @type {string | undefined} */ row) => row !== undefined && row !== between && row.startsWith(lead);
  const items = list ? listRows(list, cols) : [];
  const ends = (/** @type {number} */ at) => shown[at].startsWith(DESTINATION) || UNDERLINE.test(shown[at])
    || (items.length > 0 && shown[at] === items[0]);
  /** The rows that spell `words` when known, else those up to a link, a rule or the list. @param {string} [words] */
  const read = (words) => {
    const lines = [];
    let text = '';
    while (led(shown[index]) && (words !== undefined || !ends(index))) {
      const piece = shown[index].slice(lead.length);
      if (words !== undefined && (text === words || !words.startsWith(text + piece))) break;
      text += piece;
      lines.push(piece);
      index++;
    }
    return { text, lines };
  };
  const title = read(want);
  if (want === undefined ? !hasText(title.text) : title.text !== want) {
    return finding('label', 'the pane needs its full label');
  }
  if (type === 'heading' && title.lines.length && shown[index++] !== headingRule(level, title.lines))
    return finding('heading', 'a heading needs the rule its level draws under it');
  let shownDestination = '';
  if (shown[index]?.startsWith(DESTINATION)) shownDestination = marker().slice(DESTINATION.length);
  if (destination !== undefined && destination !== shownDestination) {
    return finding('destination', 'Link destination is missing or incomplete.');
  }
  const rowsOf = (/** @type {string} */ words) => words.split('\n').map((row) => firstText([row])).join('');
  const parts = [];
  while (shown[index] === between && led(shown[index + 1])) {
    index++;
    parts.push(read(detail?.[parts.length] === undefined ? undefined : rowsOf(detail[parts.length])).text);
  }
  if (detail && (parts.length !== detail.length || parts.some((words, i) => words !== rowsOf(detail[i])))) {
    return finding('detail', 'the pane needs every part: a callout\'s title and body, a quote\'s attribution');
  }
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
  const panes = readPanes(text, cols, (code, path, message) => findings.push({ code, path, message }));
  if (!panes) return findings;
  if (panes.length !== Math.max(1, blocks.length) || (!blocks.length && panes[0].rows.length))
    return [{ code: 'pane-count', path: 'blocks', message: 'the frame must contain exactly the expected panes' }];
  blocks.forEach((block, i) => {
    const finding = (block.id === focusId) !== panes[i].heavy
      ? { code: 'focus', path: block.id, message: 'only the active block\'s pane has the heavy focus border' }
      : checkPane(panes[i].rows, block, cols - 4 - INDENT.length, fields);
    if (finding) findings.push(finding);
  });
  return findings;
}
