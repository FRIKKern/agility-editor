// How tight Email sets a list's items, as mail-list.js writes them and mail-markup.js reads them back. Each item is a
// paragraph, and a paragraph's default margins in mail apps would space the items as far apart as blocks. Web sets a
// list tight, so the items sit 4px apart and only the list's first and last items keep the space around the block.
export const LIST_FIRST = ' style="margin-bottom: 4px;"';
export const LIST_ITEM = ' style="margin: 0 0 4px;"';
export const LIST_LAST = ' style="margin-top: 0;"';
// Every style an item may take, as a pattern source (none of them holds a pattern character).
export const LIST_STYLE = [LIST_FIRST, LIST_ITEM, LIST_LAST].join('|');

/** The style of item `index` of `count`: none for a list of one. @param {number} index @param {number} count */
export const listItemStyle = (index, count) =>
  count < 2 ? '' : index === 0 ? LIST_FIRST : index === count - 1 ? LIST_LAST : LIST_ITEM;
