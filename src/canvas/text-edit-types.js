// What an open text is told by who opened it (text-edit.js).
/** @typedef {import('./late-letters.js').Late} Late */
/** Whether Enter goes on, 'under' from the end of the words; or the text it is joined with, the one 'above' or 'below';
 * or several lines were 'pasted' in it; or what is marked 'across' several texts goes.
 * @typedef {'above' | 'below' | 'pasted' | 'across'} Change
 * @typedef {boolean | 'under' | Change} Advance */
/** What is marked over several texts. `raw`: the words of the open text, which the drag began in, before letter `at`.
 * `far`: the other texts, the nearest first, and `down` if they stand below. `to`: the letter it ends before in the
 * last of them, in the `words` that are drawn there. Without `at` all of that text is marked. `seen`: how the page was,
 * and which blocks were marked, as the author saw it last.
 * @typedef {{ raw: string, at: number, far: string[], down: boolean, to?: { at?: number, words: string },
 *   seen: { page?: object | null, ids: string } }} Marking */
/** What is left of it. `pieces`: the paragraphs, as the open text shows them until the app has answered, and the caret
 * before letter `place` in the last. `rest`: the same without what was written.
 * @typedef {{ pieces: string[], place: number, rest: string }} Left */
/** A change of it on its way. `plan`: what it does to the page as it is now, or why it can't. `lost`: what the author
 * wrote, in the words that weren't taken. `heard`: whether an input event has told of letters since.
 * @typedef {{ raw: string, at: number, plan: () => Left | string, lost: (words: string, caret: number) => string,
 *   heard: boolean }} Replaces */
/**
 * @typedef {{ multiline: boolean, paragraph?: boolean, continuation?: boolean,
 *   empty?: 'commit' | 'backspace', resume?: () => void,
 *   field?: 'caption' | 'label', title?: boolean, atStart?: boolean, reveal?: boolean,
 *   sample?: string, back?: () => void, step: (side: 'undo' | 'redo') => boolean,
 *   label: string, words: string, starter?: boolean, say: (text: string) => string,
 *   current: () => HTMLElement | null, hint: (box: HTMLTextAreaElement) => void,
 *   commit: (value: string, advance?: Advance, tail?: string[], asked?: boolean) =>
 *     string | Promise<string>, wait: (run: () => void) => boolean, asks: () => boolean,
 *   held: (words?: boolean) => void, late?: () => boolean, goOn?: (late: Late) => boolean,
 *   over?: () => void, ids?: (string | undefined)[], lost: (late: Late) => void,
 *   shutOut?: string, lines?: import('./clean-text.js').Lines,
 *   unsaved?: (why: string, words: boolean, how: string) => void,
 *   changed?: () => void, shut?: (lost?: string) => void,
 *   send?: (refocus?: boolean, advance?: Advance, sent?: string[], caret?: number) => void,
 *   undoes?: () => boolean, type?: string, joins?: (side: 'above' | 'below', words: string) => boolean,
 *   notDone?: (what: Change, why: string, words?: string) => void, front?: string,
 *   pasted?: { words: string, raw: string, from: number, to: number, at: number }
 *   across?: (marking: Marking, ids: string, lines: string[]) => Left | string, replaces?: Replaces
 * } & import('./kept-text.js').Follows} TextEdit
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
 * `joins`: whether the words can be joined with the text above or below. If not, it says why. `notDone`: the app
 * said no to that, or to what was pasted. `front`: what stands before the words in the text they were joined to.
 * `pasted`: the lines that were put in (`words`), the text as it was then (`raw`), from letter `from` to `to` in it,
 * and at which letter of the last paragraph they end (`at`).
 * `across`: what a key does to words marked over several texts, and `replaces`: what is on its way of that.
 * `undoes`: it is still the same page, so if the text was deleted, Undo brings back the `words` it had.
 */
export {};
