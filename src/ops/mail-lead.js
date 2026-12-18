// How Email draws a Hero (a heading, paragraph and action whose tone is 'lead', block-words.js): its intro larger,
// and its title larger with room above it only as the page's level-1 heading (as Web does, lead.js). Mail apps ignore
// CSS custom properties, so sizes are in pixels; the colour stays inherited, so a reader's light or dark scheme holds.
// A website-only action keeps its larger, bold label in the lead without a button shape.
// Each is a whole style attribute, as mail-markup.js reads it back.
export const LEAD_TITLE = ' style="font-size: 32px; line-height: 1.2; margin: 16px 0 12px;"';
export const LEAD_INTRO = ' style="font-size: 18px; line-height: 1.5;"';
export const LEAD_ACTION = ' style="font-size: 20px; line-height: 1.5; font-weight: bold;"';

// The pattern is built from literals and string indexing alone: no Array, String or RegExp member runs while this
// module loads, so a page that replaced one before it cannot widen the styles mail-markup.js admits.
const SYNTAX = '\\^$.*+?()[]{}|/';

/** `style` as a pattern that matches only itself. @param {string} style */
function literal(style) {
  let out = '';
  for (let i = 0; i < style.length; i++) {
    let special = false;
    for (let j = 0; j < SYNTAX.length; j++) if (style[i] === SYNTAX[j]) special = true;
    out += special ? `\\${style[i]}` : style[i];
  }
  return out;
}

export const LEAD_STYLE = `${literal(LEAD_TITLE)}|${literal(LEAD_INTRO)}|${literal(LEAD_ACTION)}`;
