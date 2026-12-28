// The words of a clean Web proof in the standalone shell: its headline, its layout line and the next step after a
// publish request. A layout can hold at every width while readers still miss the page's main heading; the headline
// says so instead of reading as fully clean. It names Email and Terminal too, so "Clean on Web" never reads as done
// while the other surfaces still differ, and never says it while the Proof lists a problem on the Web page.
import { boundField } from '../model/bound-display.js';
import { fieldGone, NO_LONGER } from '../model/missing-field.js';
import { TITLE_FIRST, titleAsked, titleFirst } from '../model/new-page.js';
import { isHeading, liveReaderBlock } from '../model/reader-words.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

export const CLEAN = 'Clean on Web';
export const CLEAN_WITH_GAPS = 'Clean on Web, with gaps';
/** Fired on the Proof's surface note with each Email and Terminal comparison: `{ email, tui, deadLinks, refused }`. */
export const SURFACES_EVENT = 'agility-surfaces';

/** @typedef {{ state: string, differences: readonly unknown[], blocked?: boolean }} SurfaceResult */
/** `deadLinks`: the page's links to a missing link target; `refused`: its images readers won't see (an address the
 * web page can't use, or one Check page couldn't load). One Proof line each, and each a problem on Web. */
/** @typedef {Record<'email' | 'tui', SurfaceResult> & { deadLinks?: readonly unknown[], refused?: readonly unknown[] }}
 *   SurfaceResults */
const SURFACES = /** @type {const} */ ([['email', 'Email'], ['tui', 'Terminal']]);
/** @param {string[]} names */
export const listed = (names) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];

/** The level the live page gives a heading block: its own, else 2, from 1 to 6. @param {Block} block */
const levelOf = ({ level }) => Math.min(6, Math.max(1, Math.round(typeof level === 'number' ? level : 2)));

/**
 * Whether readers lose the page's main heading: the draft has headings, and every heading at its top level is left
 * out of the live page (a bound field with no value yet, or no words).
 * @param {readonly Block[]} blocks @param {FieldTitles} [fields] @param {object} [values] the fields' words
 */
export function losesMainHeading(blocks, fields, values) {
  const headings = blocks.filter(isHeading);
  if (!headings.length) return false;
  const top = Math.min(...headings.map(levelOf));
  return headings.every((block) => levelOf(block) !== top || !liveReaderBlock(block, fields, values));
}

/**
 * The fields of the blocks readers miss because the document no longer has their field, one per block. Such a block
 * warns and doesn't block, as one whose field has no value yet, but it can't be filled, so the Proof names it apart.
 * @param {readonly Block[]} blocks @param {FieldTitles} [fields] @param {object} [values]
 * @returns {string[]}
 */
export function goneFields(blocks, fields, values) {
  return blocks.flatMap((block) => {
    const field = boundField(block);
    return field && fieldGone(field, fields) && !liveReaderBlock(block, fields, values) ? [field] : [];
  });
}

/** @param {number} count */
export const warningsOnWeb = (count) => `${count} ${count === 1 ? 'warning' : 'warnings'} on Web`;

/**
 * The headline of a passing proof: with gaps when readers lose the main heading or every block, or miss a block
 * whose field the document no longer has. While the Proof warns that readers get no heading, it counts the warnings
 * and never calls Web clean.
 * @param {readonly Block[]} blocks @param {FieldTitles | undefined} fields
 * @param {number} omitted the blocks the live page leaves out @param {number} [warnings] the Proof's heading warnings
 * @param {object} [values] the fields' words
 */
export function cleanHeadline(blocks, fields, omitted, warnings = 0, values = undefined) {
  if (warnings) return warningsOnWeb(warnings);
  const empty = blocks.length > 0 && omitted >= blocks.length;
  return empty || losesMainHeading(blocks, fields, values) || goneFields(blocks, fields, values).length
    ? CLEAN_WITH_GAPS : CLEAN;
}

/**
 * Another visible heading can keep the outline clean while Publish request still needs the title.
 * Keep the reader warnings and add Show for the title unless a warning already leads there.
 * `first` leads the line: the title, then how many warnings the rows hold beside it. A warning about the title itself
 * is that same fault, so it isn't counted again.
 * @param {import('../model/types.js').Section} section @param {readonly string[]} warnings
 */
export function passingHeadings(section, warnings) {
  const ask = titleFirst(section);
  const top = section.blocks.find(isHeading);
  const title = titleAsked(section);
  /** @param {Block} block @param {string} text @returns {import('../core/proof-issues.js').ProofIssue} */
  const row = (block, text) => ({ text, blockId: block.id, fix: 'heading', name: String(block.label ?? ''),
    type: block.type });
  const rows = top ? warnings.map((text) => row(top, text)) : [];
  if (ask && title && (!rows.length || title !== top)) rows.unshift(row(title, `${ask}.`));
  const more = rows.length - 1;
  return { first: ask && more > 0 ? `${ask} · ${warningsOnWeb(more)}` : ask, rows };
}

/** The Proof's problems on Web, as the headline counts them.
 * @param {Pick<SurfaceResults, 'deadLinks' | 'refused'> | undefined} surfaces */
export const webProblems = (surfaces) => (surfaces?.deadLinks?.length ?? 0) + (surfaces?.refused?.length ?? 0);
/** @param {number} count */
export const problemsOnWeb = (count) => `${count} ${count === 1 ? 'problem' : 'problems'} on Web`;

/**
 * One surface in the headline's words, also for the summary beside the surface switch: clean, its differences,
 * can't be built, else not checked. Differences are from the Web page: the first surface with any says so ("Email: 2
 * differences from Web"), and a later one gives its count alone ("Terminal: 3"). "from the Web page" in full would
 * take the summary to a third row at 390 px beside a problem on Web.
 * @param {string} name @param {SurfaceResult} result @param {boolean} [first] no surface before it has differences
 */
export function surfaceWords(name, { state, differences: { length }, blocked }, first = true) {
  if (blocked) return `${name} can’t be built`;
  if (state === 'matches') return `Clean on ${name}`;
  if (state !== 'differs') return `${name} not checked`;
  return first ? `${name}: ${length} ${length === 1 ? 'difference' : 'differences'} from Web` : `${name}: ${length}`;
}

/** Whether a surface's words count differences. @param {SurfaceResult} result */
export const differs = ({ state, blocked }) => !blocked && state === 'differs';

/**
 * A clean proof's headline across all surfaces: how many problems the Proof lists on Web, where the page is clean,
 * said once, then what differs or wasn't checked elsewhere, with each count as the surface's own preview lists it and
 * the note under the headline repeats it. No comparison: the Web headline alone.
 * @param {string} web the Web headline: `CLEAN`, `CLEAN_WITH_GAPS`, its warnings, or `first` of `passingHeadings`
 * @param {SurfaceResults} [surfaces]
 */
export function surfacesHeadline(web, surfaces) {
  if (!surfaces) return web;
  const problems = webProblems(surfaces);
  const gaps = web === CLEAN_WITH_GAPS ? ', with gaps' : '';
  const warned = web.startsWith('Clean') ? '' : web;
  const clean = problems || warned ? [] : ['Web'];
  const rest = [];
  const unchecked = [];
  let first = true;
  for (const [key, name] of SURFACES) {
    const words = surfaceWords(name, surfaces[key], first);
    if (differs(surfaces[key])) first = false;
    if (words.startsWith('Clean')) clean.push(name);
    else if (words.endsWith('not checked')) unchecked.push(name);
    else rest.push(words);
  }
  if (unchecked.length) rest.push(`${listed(unchecked)} not checked`);
  if (clean.length) rest.unshift(`Clean on ${listed(clean)}${problems ? '' : gaps}`);
  if (warned) rest.unshift(warned);
  // A title to write leads together with its warnings; without any it stands after the problems.
  const at = warned.startsWith(`${TITLE_FIRST} · `) ? 1 : 0;
  if (problems) rest.splice(at, 0, `${problemsOnWeb(problems)}${gaps}`);
  return rest.join(' · ');
}

/** The live page matching the canvas, in the same words for a passing and a blocked proof. */
const MATCHES = 'The live page matches the canvas at all 5 widths.';

/** The layout line of a passing proof. Blocks filled from a field the document no longer has are named by it, in
 * quotes, as Fill from a field names it: "1 block is filled from “intro”, which the document no longer has, …".
 * @param {number} unfilled blocks left out until filled, so not measured
 * @param {readonly string[]} [gone] `goneFields`: the field of each block left out because its field is gone */
export function layoutLine(unfilled, gone = []) {
  let line = MATCHES;
  if (unfilled === 1) line += ' 1 block is left out until it is filled, so it wasn’t measured.';
  if (unfilled > 1) line += ` ${unfilled} blocks are left out until they are filled, so they weren’t measured.`;
  if (!gone.length) return line;
  const one = gone.length === 1, names = listed([...new Set(gone)].map((field) => `“${field}”`));
  return `${line} ${gone.length} ${one ? 'block is' : 'blocks are'} filled from ${names}, ${NO_LONGER}, so `
    + `${one ? 'it wasn’t' : 'they weren’t'} measured.`;
}

/**
 * The layout line of a blocked proof: whether the live page matches the canvas at every width, else the widest shift
 * and where, else how many widths were measured. It never says the layout holds, as the issues after it may be layout;
 * a passing proof says the same words for the same measurement.
 * @param {number} widths the widths measured @param {number} shift the largest shift in px, rounded to show
 * @param {number} at its width @param {boolean} [over] whether the shift is over the limit, before rounding
 */
export function blockedLayoutLine(widths, shift, at, over = shift > 1) {
  if (widths < 5) return `Layout measured at only ${widths} of 5 widths.`;
  if (over) return `Layout shifts ${shift}px at ${at}px wide (limit 1px).`;
  return `${MATCHES}${shift ? ` Largest shift ${shift}px (limit 1px).` : ''}`;
}

/** @typedef {{ starters?: number, links?: boolean, unseen?: number }} ReaderNotes what the Proof note warns of on Web:
 * blocks with starter words (`links`: or a starter link) and blocks readers won't see. */

/**
 * The next step after a publish request on the dev server, in an author's words: no revision number and no "proof".
 * Problems on Web, starter words and blocks readers won't see don't block publishing: an author may mean to publish
 * them. So the note counts each as the Proof lists it instead of calling the page ready. The editor only hands the
 * request to the page that hosts it; this server has no publish step, so nothing leaves the browser.
 * @param {number} [problems] the problems on Web the Proof lists @param {ReaderNotes} [notes]
 */
export function publishNote(problems = 0, { starters = 0, links = false, unseen = 0 } = {}) {
  const blocks = (/** @type {number} */ count) => `${count} ${count === 1 ? 'block' : 'blocks'}`;
  const found = [problems && problemsOnWeb(problems),
    starters && `${blocks(starters)} with starter words${links ? ' or links' : ''}`,
    unseen && `${blocks(unseen)} readers won’t see`].filter((words) => typeof words === 'string');
  const one = problems + starters + unseen === 1;
  return (found.length
    ? `Checked: ${listed(found)}. ${one ? 'It doesn’t' : 'They don’t'} block publishing. `
    : 'This version of the page passed Check page and is ready to publish. ')
    + 'Your site publishes it; this local copy of the editor doesn’t, so nothing was sent.';
}
