import { imageName, missingAltText } from '../model/image-name.js';
import { liveReaderBlock } from '../model/reader-words.js';

/** @typedef {{ id: string, status: string, measured: number }} ProofLaw */

/** Counts the findings from failed judge laws for the proof panel and Publish request. */
export function proofIssues(/** @type {unknown} */ laws) {
  /** @type {ProofLaw[]} */ const failed = Array.isArray(laws) ? laws.filter((law) => law?.status === 'fail') : [];
  const count = failed.reduce((sum, { measured }) =>
    sum + (Number.isFinite(measured) && measured > 0 ? measured : 0), 0);
  const warnings = `${count} ${count === 1 ? 'warning' : 'warnings'}`;
  return { failed, count, warnings };
}

/** Images measured by the live-page proof. Keep the same rule as the judge's missing-alt law.
 * @param {readonly { id: string, kind: string, alt?: string, decorative?: boolean }[]} measured
 */
export function missingAltBlockIds(measured) {
  return measured.filter(({ kind, decorative, alt }) =>
    kind === 'image' && decorative !== true && !/[\p{L}\p{N}]/u.test(String(alt ?? '')))
    .map(({ id }) => id);
}

/** Details for the measured images, using the names their blocks have on the canvas.
 * @param {import('../model/types.js').Section['blocks']} blocks
 * @param {unknown} ids
 * @param {import('../model/bound-display.js').FieldTitles} fields
 */
export function imageProofIssues(blocks, ids, fields) {
  const missing = new Set(Array.isArray(ids) ? ids : []);
  return blocks.filter(({ id }) => missing.has(id)).map((block) => {
    const shown = liveReaderBlock(block, fields) ?? block;
    const label = imageName({ ...shown, alt: '' }, '');
    return { block, label, message: `${missingAltText(label)}.` };
  });
}

/** Keep a law's summary when individual findings are unavailable or incomplete.
 * @param {ProofLaw[]} failed @param {number} imageCount
 */
export function proofLawDetails(failed, imageCount) {
  return failed.filter(({ id, measured }) => id !== 'missing-alt' || imageCount < measured)
    .map(({ id, measured }) => `${id} (${measured})`).join(', ');
}
