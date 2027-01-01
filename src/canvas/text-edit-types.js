// What an open text is told by who opened it (text-edit.js).
/** @typedef {import('./late-letters.js').Late} Late */
/**
 * @typedef {{ multiline: boolean, paragraph?: boolean, continuation?: boolean,
 *   empty?: 'commit' | 'backspace', resume?: () => void,
 *   field?: 'caption' | 'label', title?: boolean, atStart?: boolean, reveal?: boolean,
 *   sample?: string, back?: () => void, step: (side: 'undo' | 'redo') => boolean,
 *   label: string, words: string, starter?: boolean, say: (text: string) => string,
 *   current: () => HTMLElement | null, hint: (box: HTMLTextAreaElement) => void,
 *   runs?: import('../model/paragraph-runs.js').Run[], marks?: import('./formats.js').Marks,
 *   plain?: () => string, tell?: (text: string) => void,
 *   commit: (value: string, advance?: boolean | 'under', tail?: string[], asked?: boolean,
 *     marked?: import('./marked-words.js').Marked) =>
 *     string | Promise<string>, wait: (run: () => void) => boolean, asks: () => boolean,
 *   held: (words?: boolean) => void, late?: () => boolean, goOn?: (late: Late) => boolean,
 *   over?: () => void, ids?: (string | undefined)[], lost: (late: Late) => void,
 *   shutOut?: string, lines?: import('./clean-text.js').Lines,
 *   unsaved?: (why: string, words: boolean, how: string) => void,
 *   changed?: () => void, shut?: (lost?: string) => void, send?: () => void,
 *   undoes?: () => boolean, type?: string
 * } & import('./kept-text.js').Follows} TextEdit
 * `runs`: the same words with their marks, where the paragraph is stored as a document; `marks`: what the keys and the
 * small line work with while it is open, and `tell` says what they did, politely. `plain`: why it can't get any, or ''.
 * `marked`: the marks of the words that are committed, and of each in the tail.
 * `words` are the stored words the box opens on, all selected when `starter` (its template's words, which the first
 * keystroke replaces); `commit` returns '' once saved (or nothing changed), else why
 * not; `say` announces a message and returns the id of the element that holds it; `wait` takes a blur commit
 * that must wait (a press in progress) and returns false when it may run now. `sample`: the text may stay empty,
 * and shows this word; `back` goes to the text before it. While an app `asks` for time, the letters are `late`: `goOn`
 * opens the text they go on in, or the new ones are `lost`, and it is said, with why that text took none (`shutOut`) if
 * it is there. `lines`: it was refused with lines written below its own, which are paragraphs. `held` says so of a key.
 * `ids`: the blocks that `commit` gave the paragraphs. `over`: the text closes, and what was said of its words is over.
 * `unsaved`: they were refused, whether there are any, and `how` to go on. `changed`: somebody else has changed the
 * text since. `shut`: the box is gone, and which words were `lost` with it, or the page has other words for it.
 * `send`: finishes the text as when it is left, in the box it stands in now. One that is put back is sent from there.
 * `type`: the kind of block the text is in.
 * `undoes`: it is still the same page, so if the text was deleted, Undo brings back the `words` it had.
 */
export {};
