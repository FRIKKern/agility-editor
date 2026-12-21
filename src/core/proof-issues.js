// What a blocked Web proof says, in one table: each judge law's plain sentence, naming its block by the words the
// canvas shows, and the inspector field that fixes it (the `fix` difference-focus.js reads; with none, Show stays
// on the block). No law id reaches the page: a law this table does not know still gets a plain sentence.
import { canvasLabel } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { missingAltText } from '../model/image-name.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { shortLabel, withoutStop } from '../model/short-label.js';
import {
  append, atWidths, blank, cut, failedLaws, has, lowered, mapHolds, mapLookup, mapPut, matches, newList, newMap, own,
  ownData, plainCopy, put, reader, records, trimmed,
} from './proof-issues-read.js';

/** @typedef {{ id: string, status: string, measured: number }} ProofLaw */
/** @typedef {import('./proof-findings.js').ProofFinding} ProofFinding */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('./proof-issues-read.js').Reader} Reader */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ text: string, blockId?: string, fix?: string, name: string, type?: unknown }} ProofIssue */
/** @typedef {{ name: string, block?: Block, other: string, at: string } & ProofFinding} Said */

/** The field that holds a block's words, by type. */
const WORDS_FIELD = /** @type {Record<string, string>} */ ({ __proto__: null,
  heading: 'heading', paragraph: 'text', callout: 'body', quote: 'quote', action: 'label', metric: 'metricLabel',
  figure: 'caption', image: 'caption',
});

/**
 * Each law: what it says about a named block, what it says without one, and the field that fixes it.
 * @type {Record<string, { say: (f: Said) => string, page?: (f: Said) => string, fix?: (b: Block) => string }>}
 */
const LAWS = { __proto__: null,
  'skipped-heading-level': {
    say: ({ name, level, previous }) => previous
      ? `${name} skips from level ${previous} to ${level}. Readers using headings to navigate lose a level.`
      : `${name} starts at level ${level}, with no level 1 heading above it. `
        + 'Readers using headings to navigate miss the main heading.',
    page: () => 'The headings skip a level. Readers using headings to navigate lose a level.',
    fix: () => 'level',
  },
  'empty-heading': {
    say: ({ name }) => `${name} has no words. Screen readers announce an empty heading.`,
    page: () => 'A heading has no words. Screen readers announce an empty heading.',
    fix: () => 'heading',
  },
  'missing-alt': {
    say: ({ block }) => `${missingAltText(block ? imageLabel(block) : '')}. ${ALT_HELP}`,
    page: () => `${missingAltText('')}. ${ALT_HELP}`,
    fix: () => 'alt',
  },
  'clipped-text': {
    say: ({ name, at }) => `The words in ${name} are cut off${at}. Shorten them or give the block more room.`,
    page: ({ at }) => `Some words are cut off${at}. Shorten them or give the block more room.`,
    fix: (block) => wordsField(own(block, 'type')),
  },
  overlap: {
    say: ({ name, other, at }) => `${name} overlaps ${other || 'another block'}${at}. One hides part of the other.`,
    page: ({ at }) => `Two blocks overlap${at}. One hides part of the other.`,
  },
  'box-outside-section': {
    say: ({ name, at }) => `${name} reaches outside the page${at}. Part of it is cut off.`,
    page: ({ at }) => `A block reaches outside the page${at}. Part of it is cut off.`,
  },
  'focal-outside-crop': {
    say: ({ name, at }) => `${name} crops out its focal point${at}. Readers miss the part that matters.`,
    page: ({ at }) => `An image crops out its focal point${at}. Readers miss the part that matters.`,
  },
  contrast: {
    say: ({ name, ratio, min }) => `The words in ${name} are too faint against their background`
      + `${ratio ? ` (${ratio}:1, needs ${min}:1)` : ''}. Some readers can’t make them out.`,
    page: () => 'Some words are too faint against their background. Some readers can’t make them out.',
  },
  'horizontal-scroll': {
    say: ({ name, at }) => `${name} is wider than the screen${at}, so the page scrolls sideways.`,
    page: ({ widths, at }) => widths.length ? `The page scrolls sideways${at}. Readers have to pan to read it.`
      : 'The page wasn’t measured at 320 px, so sideways scrolling wasn’t checked. Check the page again.',
  },
  'large-text': {
    say: (f) => (typeof f.kind === 'string' && has(LARGE, f.kind) ? LARGE[f.kind] : LARGE.unmeasured)(f,
      atLarge(f.widths ?? [])),
    page: (f) => (f.kind === 'sideways' ? LARGE.page : LARGE.unmeasured)(f, atLarge(f.widths ?? [])),
  },
  'reading-order': {
    say: ({ name }) => `${name} is read out of the order it’s shown in. Screen reader users hear a different page.`,
    page: () => 'Blocks are read out of the order they’re shown in. Screen reader users hear a different page.',
  },
  incomplete: {
    say: ({ reason, name }) => incompleteMeasurementWords(reason, name),
    page: ({ reason }) => incompleteMeasurementWords(reason),
  },
};
/** What the 200 % text pass found (scripts/lib/large-text.mjs), by kind.
 * @type {Record<string, (f: Said, at: string) => string>} */
const LARGE = { __proto__: null,
  squeezed: ({ name, drawn, span }, at) => `${name} is squeezed to ${drawn} of its ${span} px${at}. `
    + 'Readers who enlarge their text get a narrow strip.',
  clipped: ({ name }, at) => `The words in ${name} are cut off${at}. Shorten them or give the block more room.`,
  sideways: ({ name }, at) => `${name} is wider than the screen${at}, so the page scrolls sideways.`,
  page: (_, at) => `The page scrolls sideways${at}. Readers who enlarge their text have to pan to read it.`,
  unmeasured: (_, at) => `The page couldn’t be measured${at}, so the check can’t vouch for it. `
    + 'Check the page again.',
};
const ALT_HELP = 'Screen readers have nothing to say for it.';
const UNKNOWN = 'A check on the live page failed. Check the page again.';

/** @param {ProofFinding['reason']} [reason] @param {string} [name] */
export function incompleteMeasurementWords(reason, name = '') {
  if (typeof name !== 'string') name = '';
  if (reason === 'text-mismatch' && name) {
    return `${name} shows different words in the editor and on the live page, so its layout couldn’t be compared.`;
  }
  if (reason === 'timeout') return 'The layout check took too long. Check the page again.';
  return name ? `${name} couldn’t be measured, so the check can’t vouch for the page. Check the page again.`
    : 'Part of the page couldn’t be measured, so the check can’t vouch for it. Check the page again.';
}

/** The inspector field that holds a block's words, by type; '' for a type the table lacks. @param {unknown} type */
const wordsField = (type) => typeof type === 'string' && has(WORDS_FIELD, type) ? WORDS_FIELD[type] : '';

/** The block's own data, its alt emptied. @param {Block} block */
function imageLabel(block) {
  const data = ownData(block);
  put(data, 'alt', '');
  return canvasLabel(/** @type {Block} */ (/** @type {unknown} */ (data)), '');
}

/** " at 200 % text, 1544 px wide": the large-text pass (scripts/lib/large-text.mjs) reads 32 px text.
 * @param {number[]} widths */
const atLarge = (widths) => ` at 200 % text${widths.length ? `,${cut(atWidths(widths), 3)}` : ''}`;

/** 'Heading “Harbour notes”', or 'A heading' with no words. A sentence's full stop stays out of the quotes, as the
 * line goes on after it. @param {Block | undefined} block @param {boolean} lead starts the sentence */
function blockName(block, lead) {
  const type = typeName(own(block, 'type'));
  const words = block ? trimmed(canvasLabel(block, '')) : '';
  if (words) return `${type} “${shortLabel(withoutStop(words))}”`;
  const kind = type === 'Block' ? 'block' : lowered(type);
  const vowel = matches(VOWEL, kind);
  return `${vowel ? (lead ? 'An' : 'an') : (lead ? 'A' : 'a')} ${kind}`;
}
const VOWEL = /^[aeiou]/;

/** Counts the failed judge laws, for the Publish request. @param {unknown} laws */
export function proofIssues(laws) {
  const got = failedLaws(reader(), laws);
  return { failed: /** @type {ProofLaw[]} */ (got.failed), count: got.count };
}

/** A finding's facts: its own plain values, its widths, and the blocks it names by their words.
 * @param {Reader} read @param {Record<string, unknown>} finding @param {Map<unknown, unknown>} byId @returns {Said} */
function said(read, finding, byId) {
  const facts = plainCopy(finding);
  /** @type {(string | number)[]} */ const widths = newList();
  const given = read.list(finding.widths) ?? newList();
  for (let i = 0; i < given.length; i++) {
    const width = given[i];
    if (typeof width === 'number' || typeof width === 'string') append(widths, width);
  }
  const block = /** @type {Block | undefined} */ (facts.blockId === undefined ? undefined
    : mapLookup(byId, facts.blockId));
  const other = /** @type {Block | undefined} */ (facts.other === undefined ? undefined
    : mapLookup(byId, facts.other));
  put(facts, 'widths', widths);
  put(facts, 'block', block);
  put(facts, 'name', blockName(block, true));
  put(facts, 'other', other ? blockName(other, false) : '');
  put(facts, 'at', atWidths(widths));
  return /** @type {Said} */ (/** @type {unknown} */ (facts));
}

/** The sentence a law says without a block. @param {typeof LAWS[string]} law */
const pageWords = (law) => has(law, 'page') && law.page ? law.page : law.say;

/**
 * One plain sentence per named finding of each failed law, and one for a failed law no finding names.
 * @param {unknown} laws the bundle's laws @param {unknown} findings the named findings (proof-findings.js)
 * @param {readonly Block[]} blocks @param {FieldTitles} [fields]
 * @returns {ProofIssue[]}
 */
export function proofIssueList(laws, findings, blocks, fields) {
  const read = reader();
  const titles = fields === undefined || read.list(fields) === null ? undefined
    : /** @type {FieldTitles} */ (/** @type {unknown} */ (records(read, fields)));
  const byId = newMap();
  const given = records(read, blocks);
  for (let i = 0; i < given.length; i++) {
    const block = /** @type {Block} */ (/** @type {unknown} */ (given[i]));
    // A type shown as plain words keeps its own name here, and points to no field.
    const live = liveReaderBlock(block, titles);
    mapPut(byId, given[i].id, live?.type === block.type ? live : block);
  }
  const named = records(read, findings), failed = failedLaws(read, laws).facts;
  /** @type {ProofIssue[]} */ const issues = newList();
  for (let l = 0; l < failed.length; l++) {
    const id = failed[l].id;
    const law = typeof id === 'string' && has(LAWS, id) ? LAWS[id] : undefined;
    if (!law) {
      append(issues, { text: UNKNOWN, name: '' });
      continue;
    }
    /** @type {Record<string, unknown>[]} */ const mine = newList();
    for (let i = 0; i < named.length; i++) if (named[i].law === id) append(mine, named[i]);
    let rows = 0;
    for (let i = 0; i < mine.length; i++) {
      const blockId = mine[i].blockId;
      if (id !== 'incomplete' && (blockId === undefined || !mapHolds(byId, blockId))) continue;
      const facts = said(read, mine[i], byId);
      rows++;
      if (!facts.block) {
        append(issues, { text: pageWords(law)(facts), name: '' });
        continue;
      }
      const fix = has(law, 'fix') ? law.fix?.(facts.block) : undefined;
      /** @type {ProofIssue} */ const row = { text: law.say(facts), blockId: /** @type {string} */ (blockId),
        name: canvasLabel(facts.block, ''), type: own(facts.block, 'type') };
      if (fix) put(row, 'fix', fix);
      append(issues, row);
    }
    if (rows) continue;
    const page = mine.length ? mine[0] : blank();
    if (!mine.length) {
      put(page, 'law', id);
      put(page, 'widths', newList());
    }
    append(issues, { text: pageWords(law)(said(read, page, byId)), name: '' });
  }
  return issues;
}

/** The line under "Blocked": how many issues need a fix. @param {number} count */
export function blockedSummary(count) {
  if (!count) return 'The Web canvas and live page differ in layout. Fix the layout and check again.';
  return `${count} ${count === 1 ? 'issue needs' : 'issues need'} a fix before this page can publish.`;
}
