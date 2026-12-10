// How Email draws a Hero (a heading, paragraph and action whose tone is 'lead', block-words.js): its intro larger,
// and its title larger with room above it only as the page's level-1 heading (as Web does, lead.js). Mail apps ignore
// CSS custom properties, so sizes are in pixels; the colour stays inherited, so a reader's light or dark scheme holds.
// Its action is every action's filled button (mail-cells.js), already the primary one. Each is a whole style
// attribute, as mail-markup.js reads it back.
export const LEAD_TITLE = ' style="font-size: 32px; line-height: 1.2; margin: 16px 0 12px;"';
export const LEAD_INTRO = ' style="font-size: 18px; line-height: 1.5;"';
// The pattern source for either.
export const LEAD_STYLE = [LEAD_TITLE, LEAD_INTRO].map((style) => style.replaceAll('.', '\\.')).join('|');
