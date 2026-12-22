// Writing goes on while the standalone page saves. That page says with `draft-saving` that it takes what changes
// meanwhile in its next save (standalone-shell.js), so a writer's own step need not wait for the answer. Everything
// else, and every other host, still finds the editor locked.
let writer = false;

/** A step of someone who writes in the text. @template T @param {() => T} step @returns {T} */
export function asWriter(step) {
  const was = writer;
  writer = true;
  try { return step(); } finally { writer = was; }
}

/** @param {{ readOnly: boolean, hasAttribute: (name: string) => boolean }} el @param {boolean} [strict] a save counts
 *   for a writer too */
export const locked = (el, strict = false) => el.readOnly && (strict || !writer || !el.hasAttribute('draft-saving'));
