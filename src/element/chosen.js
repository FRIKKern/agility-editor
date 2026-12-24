// What goes with the list of chosen blocks (controller.js): what the author chose last, and what the app was told.

/** What was chosen last, and not by a step. */
export function authorChoice() {
  /** @type {string[]} */ let picked = [];
  return {
    /** A new list each time, also of the same blocks. */
    get picked() { return picked; },
    pick(/** @type {string[]} */ ids) { picked = ids; },
    /** What the page chooses in `run` isn't picked. @param {() => void} run */
    asPage(run) { const was = picked; run(); picked = was; },
  };
}

/** Tells the app which blocks are selected, and not the same twice when `compare` is set.
 * @param {import('./host-local.js').ControllerHost} host @param {() => { ids: string[], gen: number }} now */
export function selectEvents(host, now) {
  let lastIds = '';
  return {
    emit(/** @type {string} */ name, /** @type {any} */ detail) {
      if (name === 'select' && Array.isArray(detail?.ids)) lastIds = detail.ids.join('\0');
      host.onEmit(name, detail);
    },
    reset() { lastIds = ''; },
    /** @param {import('./commit.js').PostEvent} post @param {number} at */
    post(post, at, compare = true) {
      const ids = [...now().ids];
      const want = () => now().gen === at && (!compare || ids.join('\0') !== lastIds);
      if (want()) post('select', { ids }, want);
    },
  };
}
