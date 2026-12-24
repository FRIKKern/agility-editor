// Whether the app's `focusBlock` is something the author asked for, or the app's own answer to a step. The call looks
// the same, so what counts is when it comes: while a press or a key is handled, anywhere on the page, and before the
// editor has told the app of a step in that same turn. A call from a timer, a request or an `ops` listener can come
// long after, when the author is somewhere else.

const ACTS = ['pointerdown', 'pointerup', 'click', 'keydown'];
// Written out, as in canvas/hands.js: Node's own page, in the tests, takes nothing away for a plain `true`.
const HOW = { capture: true };
/** After these the app answers for itself. A `select` comes of a press too, also in the middle of its listener. */
const STEPS = ['ops', 'error'];

export function authorActs() {
  let act = /** @type {object | null} */ (null), telling = 0;
  let win = /** @type {Window | null} */ (null);
  const acts = () => {
    const now = act = {};
    // Not a microtask: the page's own listeners come after this one.
    setTimeout(() => { if (act === now) act = null; });
  };
  return {
    /** @param {HTMLElement | null} editor the one whose page is listened to, or null once it is taken out */
    listen(editor) {
      const next = editor?.ownerDocument.defaultView ?? null;
      for (const type of ACTS) {
        win?.removeEventListener(type, acts, HOW);
        next?.addEventListener(type, acts, HOW);
      }
      win = next;
      act = null;
    },
    /** Tells the app of something.
     * @param {{ emit: (name: string, detail: object) => void }} editor @param {string} name @param {object} detail */
    tell(editor, name, detail) {
      telling += 1;
      try { editor.emit(name, detail); } finally {
        telling -= 1;
        if (STEPS.includes(name)) act = null;
      }
    },
    byAuthor: () => !!act && !telling,
  };
}
