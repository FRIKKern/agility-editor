// How Terminal sets a callout apart in its pane: a rule ("▌ ") leads its title and body rows, and the row between them
// carries the rule too, so the note reads as one marked group. The rule stands at the pane's one indent, where every
// other row starts (tui-rows.js), and the callout's words wrap two cells sooner beside it.
export const INDENT = '  ';
export const RULE = '▌ ';
const GAP = RULE.trimEnd();

/** The lead of each word row and the row before each paragraph, for a pane's block type. @param {unknown} type */
export const leads = (type) => type === 'callout' ? [RULE, GAP] : ['', ''];
