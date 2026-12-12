// What a blocked Web proof says, in one table: each judge law's plain sentence, naming its block by the words the
// canvas shows, and the inspector field that fixes it (the `fix` difference-focus.js reads; with none, Show stays
// on the block). No law id reaches the page: a law this table does not know still gets a plain sentence.
import { canvasLabel } from '../model/block-name.js';
import { typeName } from '../model/block-type-name.js';
import { missingAltText } from '../model/image-name.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { shortLabel, withoutStop } from '../model/short-label.js';

/** @typedef {{ id: string, status: string, measured: number }} ProofLaw */
/** @typedef {import('./proof-findings.js').ProofFinding} ProofFinding */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */
/** @typedef {{ text: string, blockId?: string, fix?: string, name: string, type?: unknown }} ProofIssue */
/** @typedef {{ name: string, block?: Block, other: string, at: string } & ProofFinding} Said */

/** The field that holds a block's words, by type. */
const WORDS_FIELD = /** @type {Record<string, string>} */ ({
  heading: 'heading', paragraph: 'text', callout: 'body', quote: 'quote', action: 'label', metric: 'metricLabel',
  figure: 'caption', image: 'caption',
});

/**
 * Each law: what it says about a named block, what it says without one, and the field that fixes it.
 * @type {Record<string, { say: (f: Said) => string, page?: (f: Said) => string, fix?: (b: Block) => string }>}
 */
const LAWS = {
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
    fix: (block) => WORDS_FIELD[String(block.type)] ?? '',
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
    say: (f) => (LARGE[String(f.kind)] ?? LARGE.unmeasured)(f, atLarge(f.widths ?? [])),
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
const LARGE = {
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
  if (reason === 'text-mismatch' && name) {
    return `${name} shows different words in the editor and on the live page, so its layout couldn’t be compared.`;
  }
  if (reason === 'timeout') return 'The layout check took too long. Check the page again.';
  return name ? `${name} couldn’t be measured, so the check can’t vouch for the page. Check the page again.`
    : 'Part of the page couldn’t be measured, so the check can’t vouch for it. Check the page again.';
}

/** @param {Block} block */
const imageLabel = (block) => canvasLabel({ ...block, alt: '' }, '');

/** "at 320 px wide", "at 320 and 390 px wide". @param {number[]} widths */
function atWidths(widths) {
  if (!widths.length) return '';
  const list = widths.length > 1 ? `${widths.slice(0, -1).join(', ')} and ${widths.at(-1)}` : String(widths[0]);
  return ` at ${list} px wide`;
}

/** " at 200 % text, 1544 px wide": the large-text pass (scripts/lib/large-text.mjs) reads 32 px text.
 * @param {number[]} widths */
const atLarge = (widths) => ` at 200 % text${widths.length ? `,${atWidths(widths).slice(3)}` : ''}`;

/** 'Heading “Harbour notes”', or 'A heading' with no words. A sentence's full stop stays out of the quotes, as the
 * line goes on after it. @param {Block | undefined} block @param {boolean} lead starts the sentence */
function blockName(block, lead) {
  const type = typeName(block?.type);
  const words = block ? canvasLabel(block, '').trim() : '';
  if (words) return `${type} “${shortLabel(withoutStop(words))}”`;
  const plain = type === 'Block' ? 'block' : type.toLowerCase();
  const article = /^[aeiou]/.test(plain) ? 'an' : 'a';
  return `${lead ? article[0].toUpperCase() + article.slice(1) : article} ${plain}`;
}

/** Counts the failed judge laws, for the Publish request. @param {unknown} laws */
export function proofIssues(laws) {
  /** @type {ProofLaw[]} */ const failed = Array.isArray(laws) ? laws.filter((law) => law?.status === 'fail') : [];
  const count = failed.reduce((sum, { measured }) =>
    sum + (Number.isFinite(measured) && measured > 0 ? measured : 0), 0);
  return { failed, count };
}

/**
 * One plain sentence per named finding of each failed law, and one for a failed law no finding names.
 * @param {unknown} laws the bundle's laws @param {unknown} findings the named findings (proof-findings.js)
 * @param {readonly Block[]} blocks @param {FieldTitles} [fields]
 * @returns {ProofIssue[]}
 */
export function proofIssueList(laws, findings, blocks, fields) {
  const byId = new Map(blocks.map((block) => [block.id, liveReaderBlock(block, fields) ?? block]));
  const named = /** @type {ProofFinding[]} */ (Array.isArray(findings) ? findings : []);
  return proofIssues(laws).failed.flatMap(({ id }) => {
    const law = Object.hasOwn(LAWS, id) ? LAWS[id] : undefined;
    const mine = named.filter((finding) => finding.law === id);
    if (!law) return [{ text: UNKNOWN, name: '' }];
    const said = (/** @type {ProofFinding} */ finding) => {
      const block = finding.blockId === undefined ? undefined : byId.get(finding.blockId);
      const other = finding.other === undefined ? undefined : byId.get(finding.other);
      return { ...finding, block, name: blockName(block, true), other: other ? blockName(other, false) : '',
        at: atWidths(finding.widths ?? []) };
    };
    const shown = id === 'incomplete' ? mine : mine.filter(({ blockId }) => blockId !== undefined && byId.has(blockId));
    const rows = shown.map((finding) => {
      const facts = said(finding);
      if (!facts.block) return { text: (law.page ?? law.say)(facts), name: '' };
      const fix = law.fix?.(facts.block);
      return { text: law.say(facts), blockId: finding.blockId, name: canvasLabel(facts.block, ''),
        type: facts.block?.type, ...(fix && { fix }) };
    });
    if (rows.length) return rows;
    const page = mine[0] ?? { law: id, widths: [] };
    return [{ text: (law.page ?? law.say)(said(page)), name: '' }];
  });
}

/** The line under "Blocked": how many issues need a fix. @param {number} count */
export function blockedSummary(count) {
  if (!count) return 'The Web canvas and live page differ in layout. Fix the layout and check again.';
  return `${count} ${count === 1 ? 'issue needs' : 'issues need'} a fix before this page can publish.`;
}
