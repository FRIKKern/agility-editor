// How Terminal sets a callout or a quote apart in its pane: a rule leads its word rows, and the row between them
// carries the rule too, so the block reads as one marked group. A callout's rule is a half block ("▌ "); a quote's is
// a quarter block ("▎ "), quieter, as Web's muted quote rule is beside a callout's primary accent. The rule stands at
// the pane's one indent, where every other row starts (tui-rows.js), and the words wrap two cells sooner beside it.
export const INDENT = '  ';
export const RULE = '▌ ';
export const QUOTE_RULE = '▎ ';

/** The lead of each word row and the row before each paragraph, for a pane's block type. @param {unknown} type */
export const leads = (type) => type === 'callout' ? [RULE, RULE.trimEnd()]
  : type === 'quote' ? [QUOTE_RULE, QUOTE_RULE.trimEnd()] : ['', ''];
