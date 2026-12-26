// Where the page tells the author something, and what a sentence there means, for the text-owner cases. Many words can
// say the same, so each meaning takes any that do; test/text-owner-words.test.mjs shows what they take and what they
// don't.

const not = "(?:can|could|was|is|has|did|does|do|were|have|won)(?:n['’]t| ?not)\\b|\\bcan['’]t\\b";
const any = (/** @type {string[]} */ ...ways) => new RegExp(ways.join('|'), 'i');
const both = (/** @type {string} */ one, /** @type {string} */ other) =>
  `\\b(?:${one})\\b[^.!\\n]*\\b(?:${other})\\b|\\b(?:${other})\\b[^.!\\n]*\\b(?:${one})\\b`;

/** What the page tells the author now, as code for the page: every status and alert in sight, but not the reason under
 * Publish request, which is there all the time. */
export const TOLD = `[...document.querySelectorAll('[role=status], [role=alert], [aria-live]')]
  .filter((el) => !el.closest('[data-slot=agility-publish]') && el.innerText.trim()
    && el.getBoundingClientRect().width > 2).map((el) => el.innerText.trim())`;
/** The page changed, and not by the author. */
export const ELSEWHERE = any('newer version', 'some(?:where|one|body) else', 'elsewhere', 'other version',
  'another (?:tab|window|person|writer|author|version|place)', 'changed (?:by|meanwhile|since)');
/** A save is on its way. */
export const SAVING = any('\\bsaving\\b', 'being saved', 'save is on its way');
/** All is saved: a line that says that and nothing else. */
export const SAVED = /(^|\n|· )\s*(all |everything )?(changes |is |are )*saved( just now)?\s*[.!✓]?\s*($|\n)/i;
/** Something isn't saved, or nobody knows whether it is. */
export const NOT_SAVED = any('\\b(?:not|never|un)[ -]?(?:yet |been )*(?:saved|stored|confirmed|sent)\\b',
  `(?:${not})[^.!\\n]*\\b(?:save[ds]?|stored?|confirm(?:ed)?|reach(?:ed)?|sent|send)\\b`,
  both('save|saving|connection', 'failed|fails|broke|lost'));
/** Why it isn't: the server's own word, or that it was the server that refused it or had trouble. */
export const REASON = any('no room', '\\brejected\\b', '\\brefused\\b', '\\bhad (?:a )?(?:problem|trouble)\\b');
/** The page can't be edited now. */
export const LOCKED = any('\\blocked\\b', '\\b(?:read|view)[ -]?only\\b',
  `(?:${not})[^.!\\n]*\\b(?:edit(?:ed)?|changed?|writ(?:e|ten))\\b`);
/** The author's words are not lost. */
export const KEPT = any(both('words?|wrote|written|edits?|changes|text', 'still|here|kept|keep|keeps|safe'));
/** Something went wrong. */
export const WRONG = any('\\bwrong\\b', '\\bproblem\\b', '\\berror\\b', '\\breload\\b',
  '\\bfail(?:ed|s)?\\b', '\\bunable\\b',
  `(?:${not})`);
