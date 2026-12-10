const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** @param {string} text @param {number} limit */
export function budget(text, limit) {
  let sourceGraphemes = 0;
  let end = text.length;
  for (const { index } of GRAPHEMES.segment(text)) {
    if (sourceGraphemes === limit) end = index;
    sourceGraphemes++;
  }
  return { text: text.slice(0, end), graphemes: Math.min(sourceGraphemes, limit), sourceGraphemes, limit };
}

/** @param {number} count */
export function spacer(count) {
  return {
    count,
    placement: /** @type {const} */ ('after-preheader'),
    html: count ? '<span aria-hidden="true" style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all">'
      + '&zwnj;&nbsp;'.repeat(count) + '</span>' : '',
  };
}
