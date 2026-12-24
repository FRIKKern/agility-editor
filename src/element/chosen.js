// What goes with the list of chosen blocks (controller.js): what the author chose last, and what the app was told.
import { authorActs } from './author-acts.js';

/** What the author chose last, by press, by key or through a `focusBlock` they asked for (author-acts.js), and not what
 * a step or `select` chose. */
export function authorChoice() {
  /** @type {string[]} */ let picked = [], asked = picked, place = picked;
  let led = '';
  const { byAuthor, ...acts } = authorActs();
  return {
    ...acts,
    /** A new list each time, also of the same blocks. */
    get picked() { return picked; },
    /** A new list only when other blocks are chosen: a press in the block they are in already doesn't move them. */
    get place() { return place; },
    pick(/** @type {string[]} */ ids) {
      if (ids.join('\0') !== picked.join('\0')) place = ids;
      picked = ids;
      led = '';
    },
    /** The block the app went to by itself, until the author chooses one or writes on where they are. */
    get led() { return led; },
    /** Undo or Redo is pressed. `since`: what was picked then, if an open text had to be finished first. */
    asks(since = picked) { asked = since; },
    /** What is chosen once that step is through: what the author has chosen since, also when that is nothing, if it is
     * in `section` still. Else what the step says, which can be that nothing changes: undefined.
     * @param {import('../model/types.js').Section} section
     * @param {import('../history/transactions.js').Selection | null | undefined} selection the step's own */
    after(section, selection) {
      const left = picked.filter((id) => section.blocks.some((block) => block.id === id));
      if (picked !== asked && (left.length || !picked.length)) return left;
      return selection === undefined ? undefined : [...selection?.ids ?? []];
    },
    /** What the page or the app chooses in `run` isn't picked. @template T @param {() => T} run */
    asPage(run) {
      const was = picked, there = place;
      try { return run(); } finally { [picked, place] = [was, there]; }
    },
    /** The app's `focusBlock(id)`: it chooses only if the author asked for it.
     * @template T @param {string} id @param {() => T} run */
    byApp(id, run) {
      if (byAuthor()) return run();
      const went = this.asPage(run);
      led = id;
      return went;
    },
  };
}

/** Those of `ids` that are on the page, in its order.
 * @param {import('../model/types.js').Section | null} section @param {string[]} ids */
export function inOrder(section, ids) {
  const wanted = new Set(ids);
  return section?.blocks.map((block) => block.id).filter((id) => wanted.has(id)) ?? [];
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
