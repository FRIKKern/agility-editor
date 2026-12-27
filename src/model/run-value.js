// The words a piece of text keeps in `value`: a text piece's, and inline code's, as Barkpark stores it. No other type's
// `value` is words: it may be an address, a colour or a setting.

/** Read last: a piece that has words elsewhere says those. @param {unknown} type @param {unknown} value */
export const runValue = (type, value) =>
  (type === 'text' || type === 'code') && typeof value === 'string' ? value : undefined;
