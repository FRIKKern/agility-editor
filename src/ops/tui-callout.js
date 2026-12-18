// How Terminal sets a callout or a quote apart in its pane: a rule leads its word rows, and the row between them
// carries the rule too, so the block reads as one marked group. A callout's rule is a half block ("▌ "); a quote's is
// a quarter block ("▎ "), quieter, as Web's muted quote rule is beside a callout's primary accent. The rule stands at
// the pane's one indent, where every other row starts (tui-rows.js), and the words wrap two cells sooner beside it.
// The built-ins it leans on are taken at load and called through Reflect.apply, and each pair is a fresh list filled
// by definition: a page that later replaces String.prototype.trimEnd or Reflect, or plants an Array.prototype index
// setter, never changes a lead, and a type that is a proxy or carries getters is only compared, never read.
const apply = Reflect.apply;
const define = Reflect.defineProperty;
const trimEnd = String.prototype.trimEnd;

export const INDENT = '  ';
export const RULE = '▌ ';
export const QUOTE_RULE = '▎ ';

// The row between paragraphs keeps the rule's mark without its trailing space.
const RULE_MARK = apply(trimEnd, RULE, []);
const QUOTE_MARK = apply(trimEnd, QUOTE_RULE, []);

/** A fresh two-item list, each item defined as plain data: the descriptor has no prototype, so no inherited `get` or
 * `set`, and no Array.prototype setter, can intercept it. @param {string} lead @param {string} between */
function pair(lead, between) {
  /** @type {string[]} */ const list = [];
  apply(define, undefined, [list, 0, { __proto__: null, value: lead, writable: true, enumerable: true,
    configurable: true }]);
  apply(define, undefined, [list, 1, { __proto__: null, value: between, writable: true, enumerable: true,
    configurable: true }]);
  return list;
}

/** The lead of each word row and the row before each paragraph, for a pane's block type. @param {unknown} type */
export const leads = (type) => type === 'callout' ? pair(RULE, RULE_MARK)
  : type === 'quote' ? pair(QUOTE_RULE, QUOTE_MARK) : pair('', '');
