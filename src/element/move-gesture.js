// Undo groups end independently of the save queue. A delayed move retains the group it was typed in.
import { KEY_IDLE_MS } from './keyboard.js';

/** @param {() => Document | undefined} documentFor @param {() => void} finish */
export function moveGesture(documentFor, finish) {
  /** @type {symbol | undefined} */ let group;
  /** @type {ReturnType<typeof setTimeout>} */ let timer;
  /** @type {Document | undefined} */ let doc;
  function end() {
    clearTimeout(timer);
    doc?.removeEventListener?.('visibilitychange', leave);
    doc?.defaultView?.removeEventListener?.('blur', leave);
    doc = undefined;
    group = undefined;
  }
  function leave() {
    finish();
    end();
  }
  return {
    end,
    get group() { return group; },
    touch() {
      if (!group) {
        group = Symbol();
        doc = documentFor();
        doc?.addEventListener?.('visibilitychange', leave);
        doc?.defaultView?.addEventListener?.('blur', leave);
      }
      clearTimeout(timer);
      timer = setTimeout(leave, KEY_IDLE_MS);
      return group;
    },
  };
}
