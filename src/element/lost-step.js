// A save that ends before the app has answered a step gives the editor a new revision, and that drops the step
// (host-local.js). The page is then drawn as it is, and the bar says so until the next step is taken.
import { STANDALONE_HISTORY } from '../history/stack.js';
import { putSaid, sayIn } from '../chrome/said-place.js';

const LOST = 'The page was saved before your last change was accepted. Make the change again.';
const SHORT = 'Last change not made. Make it again.';

/** @type {WeakMap<HTMLElement, HTMLElement>} */ const lines = new WeakMap();

/** A line of its own, so that it stands beside words that wait or were lost. @param {HTMLElement} editor */
function lineOf(editor) {
  const found = lines.get(editor);
  if (found) return found;
  const line = editor.ownerDocument.createElement('p'), empty = () => sayIn(line, '');
  line.dataset.slot = 'agility-lost-step';
  line.style.margin = '0';
  putSaid(editor, [line], 'unsaved', { fits: true, empty });
  editor.addEventListener('bp-agility:ops', empty);
  lines.set(editor, line);
  return line;
}

/** Gives the editor the revision that a save or a publish ended with.
 * @param {import('./bp-agility.js').BpAgility} editor @param {string} rev */
export function takeRev(editor, rev) {
  const { request, page } = editor[STANDALONE_HISTORY](), lost = request.waits() && rev !== editor.rev;
  editor.rev = rev;
  // Drawing can end an open text, and the app may then put in another page: nothing was lost on that one.
  if (!lost || editor[STANDALONE_HISTORY]().page !== page) return;
  editor.refreshValues();
  if (editor[STANDALONE_HISTORY]().page === page) sayIn(lineOf(editor), LOST, { short: SHORT });
}
