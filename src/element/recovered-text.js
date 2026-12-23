// A text the author wrote that has no place on the page any more, since its page or its block is gone. It stays here,
// past every answer, choice, Undo, Load and Reset, until the author has removed it: the bar has a button for it
// (../chrome/said-row.js), and the button a dialog with all the words (../chrome/recovered-dialog.js).
import { createChromeButton } from '../chrome/button.js';
import { recoveredDialog } from '../chrome/recovered-dialog.js';
import { putSaid, saidPlace, sayIn } from '../chrome/said-place.js';
import { putRow } from '../chrome/said-row.js';

/** @typedef {import('../chrome/recovered-dialog.js').Recovered} Recovered */
/** @typedef {{ texts: Recovered[], note: HTMLElement, button: HTMLElement, sync: () => void,
 *   dialog: ReturnType<typeof recoveredDialog> }} Kept */
/** @type {WeakMap<HTMLElement, Kept>} */
const kept = new WeakMap();
export const SOME = 'Some text wasn’t saved.', NAME = 'Recovered text';

/** Sent on the canvas when `holdsRecovered` may have turned (sdk.js). */
export const RECOVERED = 'agility-recovered';
const unfetched = (/** @type {Recovered[]} */ texts) => texts.some(({ copied, removed }) => !copied && !removed);
/** Whether there is a text the author has neither copied nor removed. @param {HTMLElement | null} canvas */
export const holdsRecovered = (canvas) => Boolean(canvas && unfetched(kept.get(canvas)?.texts ?? []));

/** @param {HTMLElement} canvas @returns {Kept} */
function make(canvas) {
  const doc = canvas.ownerDocument, note = doc.createElement('p');
  note.dataset.slot = 'agility-recovered-note';
  note.setAttribute('role', 'status');
  note.style.cssText = 'margin:0';
  /** @type {Recovered[]} */ const texts = [];
  const { host, slot, setDisabled } = createChromeButton(doc, NAME, () => dialog.open());
  setDisabled(false);
  // UI SDK's button has no box of its own to lay out. As high as the button: a line of words is higher.
  const row = doc.createElement('div');
  row.dataset.slot = 'agility-recovered';
  row.style.display = 'flex';
  row.append(host);
  slot.setAttribute('aria-haspopup', 'dialog');
  // A press leaves an open text open, with its caret: the dialog takes focus from there, and gives it back.
  host.addEventListener('mousedown', (event) => event.preventDefault());
  /** Leaving the page would lose them. Each editor asks for its own. @param {BeforeUnloadEvent} event */
  const warn = (event) => { event.preventDefault(); event.returnValue = true; };
  const sync = () => {
    const holds = canvas.isConnected && unfetched(texts), EventCtor = doc.defaultView?.Event ?? Event;
    doc.defaultView?.[holds ? 'addEventListener' : 'removeEventListener']?.('beforeunload', warn);
    canvas.dispatchEvent(new EventCtor(RECOVERED));
  };
  const dialog = recoveredDialog(doc, texts, {
    title: NAME, changed: sync,
    // Seen, the line has done its work. The button stays for as long as there is something to fetch.
    opened: () => { if (note.textContent) sayIn(note, ''); },
    closed() {
      if (note.textContent) sayIn(note, '');
      for (let i = texts.length - 1; i >= 0; i--) if (texts[i].removed) texts.splice(i, 1);
      const left = texts.length > 0;
      if (!left) putRow(canvas.parentElement, null);
      sync();
      return left ? slot : null;
    },
  });
  const entry = { texts, note, button: row, sync, dialog };
  kept.set(canvas, entry);
  return entry;
}

/** Keeps the words of a text that lost its place, and says so. @param {HTMLElement} canvas @param {Recovered} text */
export function recover(canvas, text) {
  const { texts, note, button, dialog, sync } = kept.get(canvas) ?? make(canvas), editor = canvas.parentElement;
  texts.unshift(text);
  if (editor && !(saidPlace(editor) ?? editor).contains(note)) {
    if (!putSaid(editor, [note], 'answer', { fits: true, yields: true })) editor.append(note);
  }
  if (editor && !editor.contains(dialog.root)) editor.append(dialog.root);
  putRow(editor, button);
  // Read once in full, and shown in few words: all of it is behind the button.
  sayIn(note, `${text.name} not saved: ${text.why}. It is in ${NAME}: ${text.text}`, { shown: SOME, short: SOME });
  dialog.added(text);
  sync();
}

/** The editor is taken down or put back: only an editor on the page can ask before the author leaves it.
 * @param {HTMLElement | null} canvas */
export const followRecovered = (canvas) => { if (canvas) kept.get(canvas)?.sync(); };
