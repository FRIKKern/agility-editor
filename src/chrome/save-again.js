// A save on Agility's own page that was refused by a server in trouble, or got no answer, is tried again without a
// press. The page is read first, quietly: a server that hangs then holds up neither Reset nor Retry save. Only when
// that answers does the ordinary save go. It waits longer each time, and never gives up: an author who leaves the page
// open has the words stored once the server is back.
import { CHANGED, DraftConflict, readPage, unlike } from './standalone-request.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */

/** How long it waits after each try, in ms, and then each time. */
const WAITS = [5, 10, 20, 40, 60].map((s) => s * 1000), REST = 300000;
/** The least time between two tries, whatever happens. */
const LEAST = WAITS[0];

/** Whether trying again may help. `status` is the answer's, and 0 when none came, or none that could be read.
 * @param {{ status?: number }} error */
export const mayPass = ({ status }) => status === 0 || Number(status) >= 500 || status === 408 || status === 429;

/** @template Page
 * @param {Window} win
 * @param {{ holds: () => boolean, read: (signal: AbortSignal) => Promise<Page>, found: (now: Page) => void,
 *   refused: (error: any) => void }} hooks
 * `holds`: the author is asked something, and a save would take the press on it away. `found`: the server answers, so
 * the page can be saved. `refused`: it says no, and will again. */
function saveAgain(win, { holds, read, found, refused }) {
  let on = false, tried = 0, last = 0;
  /** Whether the line came back, or the page was shown, during a save or a read. */ let early = false;
  /** Whether the author has left the page. The browser may keep it, and bring it back. */ let away = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let timer;
  /** @type {AbortController | null} the read on its way */ let reading = null;
  const wait = (/** @type {number} */ ms) => {
    clearTimeout(timer);
    if (!away) timer = setTimeout(run, ms);
  };
  const next = () => {
    wait(early ? LEAST : WAITS[tried++] ?? REST);
    early = false;
  };
  function rest() {
    clearTimeout(timer);
    timer = undefined;
    reading?.abort();
    reading = null;
  }
  async function run() {
    rest();
    if (holds()) return wait(LEAST);
    early = false;
    last = Date.now();
    const mine = reading = new AbortController();
    try {
      const now = await read(mine.signal);
      if (reading !== mine) return; // The author, or a newer try, was first.
      rest();
      if (holds()) return wait(LEAST);
      on = false;
      found(now);
    } catch (error) {
      if (reading !== mine) return;
      reading = null;
      if (mayPass(error)) {
        if (timer === undefined) next();
        return;
      }
      rest();
      on = false;
      refused(error);
    }
  }
  /** Now is a good time, but never too soon after the last try. */
  function soon() {
    early = true;
    if (on) wait(Math.min(LEAST, Math.max(0, last + LEAST - Date.now())));
  }
  win.addEventListener('online', soon);
  // A read on its way goes on: on a slow line it would never end if each look at the page began it anew.
  const shown = () => {
    if (win.document?.hidden) return;
    away = false;
    if (reading) early = true; else soon();
  };
  for (const type of ['visibilitychange', 'pageshow']) win.addEventListener(type, shown);
  win.addEventListener('pagehide', () => {
    away = true;
    rest();
  });
  return {
    /** Something is sent, or the page is another: nothing waits any more. */
    stop() {
      rest();
      on = early = false;
    },
    /** That has ended. @param {boolean} again whether the page still has a save to try
     * @param {boolean} byItself whether nobody asked for what ended: after the author's own, the waits begin anew */
    ended(again, byItself) {
      rest();
      on = again;
      if (!on || !byItself) tried = 0;
      if (!on) return;
      last = Date.now();
      next();
    },
  };
}

/** @param {Element | null} node @param {string} tag what it stands in */
const open = (node, tag) =>
  Boolean(/** @type {(HTMLElement & { open?: boolean }) | null | undefined} */ (node?.closest?.(tag))?.open);

/** A save that failed on `el`'s page is tried again without a press. A page of Barkpark's never is: `state.again` is
 * false there.
 * @param {import('./standalone-shell.js').ShellEditor} el
 * @param {ReturnType<typeof import('./standalone-save-state.js').createSaveState>} state
 * @param {{ saved: () => Draft, page: () => unknown, save: () => void, sync: () => void }} shell
 * `saved`: what the server had last. `page`: which page is open, another one once it is replaced. */
export function mountTries(el, state, { saved, page, save, sync }) {
  const doc = el.ownerDocument;
  /** The page the save failed for. */ let failedOn = page();
  /** Whether what was last done is such a try. */ let byItself = false;
  const refused = (/** @type {Error} */ error) => {
    byItself = true;
    state.failed(error, 'save');
    sync();
  };
  const tries = saveAgain(doc.defaultView, {
    // A question in a dialog, or in the panel (binding-panel.js). And More: a save would switch Reset off in it.
    holds: () => !!doc.querySelector('[data-slot=agility-asks]') || open(doc.getElementById('reset'), 'ui-popover')
      || [...doc.querySelectorAll('[data-dialog-actions]')].some((node) => open(node, 'ui-dialog')),
    read: (signal) => readPage(signal, saved(), el.section),
    found(now) {
      if (page() !== failedOn || !el.section) {
        byItself = true;
        state.forget();
        sync();
      } else if (unlike(now, saved())) refused(new DraftConflict(CHANGED));
      else save();
    },
    refused,
  });
  return {
    get byItself() { return byItself; },
    /** Something is sent. @param {boolean} own whether it is a try */
    stop(own) {
      byItself = own;
      tries.stop();
    },
    /** That has ended. @param {boolean} again whether the page still has a save to try */
    ended(again) {
      failedOn = page();
      tries.ended(again, byItself);
    },
  };
}
