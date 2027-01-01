// The small line by the selected words, with Bold, Italic and Link. Nothing is shown yet: the keys work without it.

/** What the line works with. It is the same object for as long as the text is open, also when its box changes kind.
 * `rect`: the selected words on the screen, null when none are. `state`: of those words, or of what is written next.
 * `mixedLink`: some of them are in a link and some aren't, or in another. `link`: '' takes the link off; the answer is
 * '' or why not. `focus`: back to the same selected words. `onChange`: what happened, until the answer is called;
 * 'ask-link' is Cmd/Ctrl+K, and 'select' isn't sent while a mouse is still dragging.
 * @typedef {{ doc: Document, box: () => HTMLElement, rect: () => DOMRect | null, range: () => [number, number],
 *   state: () => { bold: boolean, italic: boolean, href: string, mixedLink: boolean },
 *   toggle: (kind: 'bold' | 'italic') => void, link: (href: string) => string, focus: () => void,
 *   onChange: (fn: (why: Why) => void) => () => void }} Formats */
/** @typedef {'select' | 'type' | 'mark' | 'ask-link' | 'close'} Why */

/** Called when a paragraph's text opens. An element in `[data-slot="agility-format-line"]` counts as in the text, so
 * focus there doesn't close it. @param {Formats} _formats @returns {() => void} takes the line away */
export const formatLine = (_formats) => () => {};
