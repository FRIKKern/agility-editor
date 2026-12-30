// What a picture on its way needs to know about the page it is for. A page can be replaced while the picture is made
// ready (Reset, Undo reset, Load the newer version), and nothing chosen for the old one may land in the new one, even
// where a block has the same id. The author may also have a text open on the canvas: putting a picture in draws the
// canvas again, which would close it, so the picture waits.
import { STANDALONE_HISTORY } from '../history/stack.js';
import { undoGivesUp } from './picture-undo.js';
import { shortOf, withShort } from './said-fit.js';
import { putSaid, sayIn, settleSaid } from './said-place.js';
import { locked } from './save-lock.js';

/** @typedef {HTMLElement & { readOnly: boolean, section?: import('../model/types.js').Section,
 *   [STANDALONE_HISTORY]?: () => { prepare?: Function, busy?: () => boolean } }} PictureEditor */

// An open text says so with the attribute (../element/open-words.js); the text box and the paragraph form are known
// by what they are, as they are there. The panel's picture fields use it too, while a picture is on its way.
const WRITING = '[data-agility-unsaved]:not([data-block-type]), [data-slot=agility-text], '
  + '[aria-label="Edit paragraph"][role=group]';

/** @param {string} name */
export const replacedWords = (name) => withShort(
  `“${name}” was not added, since the page it was chosen for was replaced.`, `“${name}” was not added.`);

/** That, after what the page says already. In little room the new words stand alone: the others have been seen.
 * @param {string | null} before @param {string} words */
export const wordsAfter = (before, words) =>
  withShort([before, words].filter(Boolean).join(' '), shortOf(words) || words);

/** @param {Document | undefined} doc none in a panel that stands alone @param {Element} panel the block inspector */
export function picturePage(doc, panel) {
  const editor = () => /** @type {PictureEditor | null} */ (doc?.querySelector?.('bp-agility') ?? null);
  /** @type {HTMLElement | undefined} */ let own;
  /** Never shown, only read: words that are added to a line which has been read. @type {HTMLElement | undefined} */
  let voice;
  /** What stays the same for as long as the page does: its Undo. The editor starts a new one exactly when a page is
   * put in, never for a save, an edit, Undo or someone else's step. */
  const mark = () => editor()?.[STANDALONE_HISTORY]?.().prepare;
  return {
    mark,
    /** Until `over`, Undo on this page gives up a picture that is on its way (picture-undo.js).
     * @param {AbortSignal} over @param {() => void} giveUp */
    undoes(over, giveUp) {
      const was = mark();
      undoGivesUp(editor(), over, () => mark() === was, giveUp);
    },
    /** Whether the editor takes no step now, as while the page is replaced. During a save of an edit it takes every
     * step at once, a picture too, and the next save has it (save-lock.js). */
    locked() {
      const el = editor();
      return el !== null && locked(el);
    },
    /** Runs a step, and says whether it was taken, or else why the editor refused it: nothing when it is only busy. An
     * app can take its time: then `late` is whether it said yes in the end, or nothing when the step was dropped before
     * that, as when the host sets `rev` (contract 0.2).
     * @param {() => unknown} run @param {() => Promise<unknown>} wait between two looks at whether it has answered
     * @param {(ops: any[]) => boolean} [comes] a yes that took its time has come, and the panel hasn't heard of it yet.
     * It answers whether the yes is to this step
     * @param {string} [id] @param {(editor: HTMLElement) => void} [removed] the block went before the edit landed
     * @returns {{ taken: boolean, no?: { technical?: string }, late?: Promise<boolean | undefined> }} */
    sends(run, wait, comes, id, removed) {
      const el = editor(), ANSWERS = ['bp-agility:ops', 'bp-agility:error', 'bp-agility:select'];
      /** @type {CustomEvent | undefined} */ let answer;
      let sent = false, dropped = false;
      const busy = () => Boolean(el?.[STANDALONE_HISTORY]?.().busy?.());
      const hear = (/** @type {Event} */ event) => {
        // Delete chooses another block before reporting the step. Undo can follow before the next poll.
        const reply = /** @type {CustomEvent} */ (event), selects = event.type === ANSWERS[2];
        if (sent && el && removed && (!answer || dropped || no()) && (selects
          ? el.section?.blocks.every((block) => block.id !== id) : event.type === ANSWERS[0]
            && reply.detail.ops.some((op) => op.op === 'remove-block' && op.id === id))) {
          answer = reply;
          dropped = true;
          over();
          return removed(el);
        }
        // While the step waits, an error is about something else, such as a page that can't be read.
        if (answer || selects || sent && busy()) return;
        answer = reply;
        // A yes to a later step: this one was dropped before that.
        if (sent && event.type === ANSWERS[0]) dropped = comes?.(answer.detail.ops) === false;
      };
      const over = () => { for (const name of ANSWERS) el?.removeEventListener(name, hear, true); };
      const no = () => answer?.type === 'bp-agility:error' ? answer.detail ?? {} : undefined;
      // Nothing is heard of a step that was dropped, or whose page was replaced. The editor isn't busy with it then.
      const waits = () => !answer && busy();
      const late = async () => {
        while (waits()) await wait();
        over();
        return answer && !dropped ? !no() : undefined;
      };
      for (const name of ANSWERS) el?.addEventListener(name, hear, true);
      let taken = false;
      try { taken = run() !== false; } finally { if (!taken || !waits()) over(); }
      sent = true;
      return taken ? { taken, late: waits() ? late() : undefined } : { taken, no: no() };
    },
    /** Whether another page is being put in this one's place. */
    replacing: () => editor()?.getAttribute('draft-saving') === 'load',
    /** Whether the author has a text open on the canvas. */
    writing: () => Boolean(editor()?.querySelector(WRITING)),
    /** Says something about the page as a whole, where it says that it was reset: no block is selected then. An app
     * without that line gets one in the panel. @param {string} words */
    say(words) {
      if (!doc) return;
      const line = doc.getElementById('reset-status');
      if (line) {
        const before = line.textContent, all = wordsAfter(before, words);
        // Alone it stands until the next edit. After what Reset says, it is part of that answer.
        if (!before) line.toggleAttribute('data-stands', true);
        if (before && !voice) {
          const made = doc.createElement('p');
          if (putSaid(editor(), [made], 'stands', { speaks: () => false })) voice = made;
        }
        line.toggleAttribute('data-quiet', Boolean(before && voice));
        line.textContent = all;
        settleSaid(line);
        if (line.hasAttribute('data-quiet')) sayIn(voice, words);
        line.removeAttribute('data-quiet');
        return;
      }
      if (!own) {
        own = doc.createElement('p');
        own.setAttribute('role', 'status');
        panel.append(own);
      }
      own.textContent = words;
    },
    /** Takes the panel's own line away. */
    clear() { if (own) own.textContent = ''; },
  };
}
