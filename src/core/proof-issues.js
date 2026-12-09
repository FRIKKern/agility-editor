/** @typedef {{ id: string, status: string, measured: number }} ProofLaw */

/** Counts the findings from failed judge laws for the proof panel and Publish request. */
export function proofIssues(/** @type {unknown} */ laws) {
  /** @type {ProofLaw[]} */ const failed = Array.isArray(laws) ? laws.filter((law) => law?.status === 'fail') : [];
  const count = failed.reduce((sum, { measured }) =>
    sum + (Number.isFinite(measured) && measured > 0 ? measured : 0), 0);
  const warnings = `${count} ${count === 1 ? 'warning' : 'warnings'}`;
  return { failed, count, warnings };
}
