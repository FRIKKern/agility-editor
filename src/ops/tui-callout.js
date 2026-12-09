// How Terminal sets a callout apart in its pane: a rule ("▌ ") leads its title and body rows where other panes
// indent two spaces, and the row between them carries the rule too, so the note reads as one marked group. The rule
// takes the indent's two cells, so a callout wraps at the same columns as any other pane, at 80, 100 or 120.
export const INDENT = '  ';
export const RULE = '▌ ';
const GAP = RULE.trimEnd();

/** The lead of each word row and the row before each paragraph, for a pane's block type. @param {unknown} type */
export const leads = (type) => type === 'callout' ? [RULE, GAP] : [INDENT, ''];
