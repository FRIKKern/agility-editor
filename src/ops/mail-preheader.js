// The one hidden preheader a message may open with: the inbox's preview text, then spacers that keep the body's first
// words out of the preview. Mail apps show it beside the subject and never in the message. Its text is escaped, and
// the mail checks (mail-markup.js, mail-compat.js) admit this exact element and nothing like it.

// Escaped text as the mail grammar reads it: no markup, quotes or controls, and only the references `escape` writes.
export const ESCAPED_CHAR = String.raw`[^<>&\x22\x27\r\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]`;
export const ESCAPED = `(?:${ESCAPED_CHAR}|&(?:lt|gt|amp|quot|#39|#13);)*`;
// The grammar also reads previously generated mail without a direction attribute.
export const AUTO_DIR = '(?: dir="auto")?';

export const PREHEADER_STYLE = 'display: none; max-height: 0; overflow: hidden; mso-hide: all;';
export const PREHEADER_SPACER = '&zwnj;&nbsp;';
const SOURCE = `<div style="${PREHEADER_STYLE}"${AUTO_DIR}>${ESCAPED}(?:${PREHEADER_SPACER})*</div>`;

/** The preheader wherever it sits: a whole message puts it first in its body. */
export const PREHEADER = new RegExp(SOURCE);
/** The preheader at the start of a mail table's HTML. */
export const LEADING_PREHEADER = new RegExp(`^${SOURCE}`);
