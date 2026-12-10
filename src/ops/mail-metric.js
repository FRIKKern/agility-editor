// How Email draws a metric (a callout whose tone is 'metric', block-words.js): its figure, the callout's title, large
// over its label. Mail apps ignore CSS custom properties, so the size is in pixels; the colour stays inherited.
export const FIGURE = ' style="font-size: 28px; line-height: 1.2;"';
// How a callout's title opens, a figure or not, as mail-markup.js reads it back (a pattern source).
export const TITLE = `<p(?:${FIGURE.replaceAll('.', '\\.')})?><strong>`;
