// Seam 4: apply(ops, label?) names its undo step "Undo <label>". The label is additive, so a 0.1 host that passes
// ops alone, or a label that is not a non-empty string, gets the plain "Edit" step.

/** @param {unknown} label @returns {string} */
export const stepLabel = (label) => (typeof label === 'string' && label ? label : 'Edit');
