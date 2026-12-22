// The words the surface comparison says beside the surface switch's previews and in the Web proof's note: how each
// preview compares with Web, and what stops one being built, named by block.
import { STARTER_WORDS, starterText } from '../core/starter-words.js';
import { gapLines } from './proof-note-shows.js';
import { shortShowName } from './show-label.js';

/** @typedef {import('./surface-parity-checks.js').Parity} Parity */
/** @typedef {import('./surface-parity-checks.js').Difference} Difference */
/** @typedef {import('../model/bound-display.js').ReaderGap} ReaderGap */
/** @typedef {import('./proof-note.js').WebProblem} WebProblem */
/** @typedef {ReturnType<typeof import('../core/starter-words.js').starterNotes>} Starters */

/** @param {string[]} names "A, B and C" */
const listed = (names) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];

/** What stops a surface being built, with its verb: its blocks by name, cut as their Show buttons cut them, then any
 * issue without one.
 * @param {Difference[]} differences @param {ReadonlyMap<string, string>} names */
function stoppers(differences, names) {
  const stops = differences.filter(({ stops }) => stops);
  const named = new Set(stops.flatMap(({ blockId }) => blockId && names.has(blockId) ? [blockId] : []));
  const quoted = [...named].map((id) => `“${shortShowName(names.get(id) ?? '')}”`);
  const rest = stops.filter(({ blockId }) => !blockId || !named.has(blockId)).length;
  if (rest === 1 && !quoted.length) return 'the issue its preview lists is';
  if (!quoted.length) return rest ? `the ${rest} issues its preview lists are` : 'the issues are';
  if (rest) quoted.push(`${rest} more ${rest === 1 ? 'issue' : 'issues'}`);
  return `${listed(quoted)} ${quoted.length > 1 ? 'are' : 'is'}`;
}

/** @param {Parity} parity @param {string} where @param {ReadonlyMap<string, string>} [names] each block's name */
export function shortCopy({ state, differences, blocked }, where, names = new Map()) {
  const { length } = differences;
  if (blocked) return `can’t be built until ${stoppers(differences, names)} fixed`;
  if (state === 'differs') return `${length} ${length === 1 ? 'difference' : 'differences'}${where}`;
  return { matches: `no differences found${where}`, unchecked: 'not checked yet', failed: 'could not check' }[state];
}

/** What a preview's region says first, above its differences.
 * @param {Parity} parity @param {string} name @param {string} where @param {string} more */
export function longCopy({ state, differences: { length }, blocked }, name, where, more) {
  if (blocked) return `${name} can’t be built until the issues below are fixed.${more}`;
  if (state === 'differs') {
    const count = length === 1 ? 'One difference' : `${length} differences`;
    return `${count} between the saved Web page and ${name}${where}.${more}`;
  }
  return {
    matches: `No differences found by the ${name} checks${where}.${more}`,
    unchecked: `Save a page with blocks to compare it with ${name}.`,
    failed: `Could not compare the saved page with ${name}.`,
  }[state];
}

/**
 * The Web proof's note on the other surfaces: what readers miss, then the blocks still carrying a template's starter
 * words or link (a sentence each, past three one for all), the links to a missing link target and the images readers
 * won't see, then which previews differ or can't be built. Each count is the one the preview and
 * the Proof headline give, those items included. A preview that can't be built names the blocks that stop it.
 * @param {{ email: Parity, tui: Parity, gaps?: ReaderGap[], starters?: Starters,
 *   deadLinks?: WebProblem[], refusedImages?: WebProblem[] }} parity
 * @param {number} cols @param {ReadonlyMap<string, string>} [blockNames] each block's name, as its Show says it
 */
export function proofNoteText(parity, cols, blockNames) {
  const names = /** @type {const} */ ([['email', 'Email', ''], ['tui', 'Terminal', ` at ${cols} characters`]]);
  const missing = gapLines(parity.gaps ?? [], blockNames);
  const shown = names.filter(([key]) => parity[key].blocked || parity[key].state === 'differs');
  const findings = shown.map(([key, name, where]) =>
    `${name} ${parity[key].blocked ? '' : 'shows '}${shortCopy(parity[key], where, blockNames)}`);
  const which = shown.map(([, name]) => name).join(' and ');
  // the note names whose differences don't block: a blocked Proof above it has its own that do
  // Starter words do block it. They are in the counts, and their own line says what to do.
  const starts = (parity.starters ?? []).some(({ words }) => words);
  const other = shown.some(([key]) => parity[key].blocked
    || parity[key].differences.some(({ message }) => message !== STARTER_WORDS));
  const free = `${!starts ? `${which} differences don’t block publishing. ` : !other ? ''
    : `The other ${which} differences don’t block publishing. `}See the ${which} preview${shown[1] ? 's' : ''}.`;
  const note = findings.length && `${findings.join(' and ')}.\n${free}`;
  const problems = [...parity.deadLinks ?? [], ...parity.refusedImages ?? []].map(({ message }) => message);
  return [...missing, starterText(parity.starters ?? []), ...problems, note].filter(Boolean).join('\n');
}
