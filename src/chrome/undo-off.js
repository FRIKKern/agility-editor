// What a key for Undo or Redo is told while its button in the bar is off and the editor takes no step: that the host has
// locked the page, or that the page is on its way. With nothing to take back there is nothing to say.
import { putSaid, sayIn } from './said-place.js';
import { NO_EDIT } from './save-lock.js';

/** Why nothing is undone now, or ''. @param {import('./bar.js').BarState | null} state */
const why = (state) => state?.readOnly ? (state.waits ? `${state.waits}.` : NO_EDIT) : '';

/** @param {Document} doc @param {HTMLElement} bar */
export function undoOff(doc, bar) {
  /** Its line in the bar, from the first answer on. @type {HTMLElement | null} */ let line = null;
  const quiet = () => { if (line?.textContent) sayIn(line, ''); };
  // Once something else is said in its place, it doesn't come back. An error that stands keeps the place, and this is
  // only read out.
  const covered = () => { if (line?.parentElement?.hidden) quiet(); };
  function put() {
    const Observer = doc.defaultView?.MutationObserver;
    if (!Observer) return null;
    const node = doc.createElement('p');
    node.dataset.slot = 'agility-undo-why';
    node.style.cssText = 'margin:0;min-width:0';
    if (!putSaid(bar.parentElement, [node], 'answer', { fits: true, empty: quiet })) return null;
    new Observer(covered).observe(/** @type {HTMLElement} */ (node.parentElement), { attributeFilter: ['hidden'] });
    return node;
  }
  return {
    /** Answers one press. @param {import('./bar.js').BarState | null} state */
    say(state) {
      const words = why(state);
      if (!words) return;
      line ??= put();
      if (line) sayIn(line, words);
      covered();
    },
    /** It goes with its reason. @param {import('./bar.js').BarState} state */
    sync(state) { if (line && line.textContent !== why(state)) quiet(); },
  };
}
