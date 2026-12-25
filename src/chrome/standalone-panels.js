// The panels of Agility's own page. Each is mounted once, before the page is there. It hears when the page is busy and
// when it is not, and what was stored. One that fails takes nothing with it.

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').OnBusy} OnBusy */
/** @typedef {import('./standalone-shell.js').OnSaved} OnSaved */
/**
 * @template {import('./standalone-shell.js').ShellEditor} Editor
 * @typedef {{ doc: Document, editor: Editor, details: Element, inspector: Element, nav: Element,
 *   getDraft: () => Draft | undefined, isBusy: () => boolean, onBusy: (cb: OnBusy) => () => void,
 *   setFields: (fields: import('../model/doc-fields.js').DocField[]) => void }} PanelContext
 */

/** @template Context @param {ReadonlyArray<{ id: string, mount: (ctx: Context) => OnSaved | void }>} panels
 * @param {Omit<Context, 'onBusy'>} base */
export function mountPanels(panels, base) {
  /** @type {{ id: string, cb: OnBusy }[]} */ const followers = [];
  /** @type {{ id: string, onSaved: OnSaved }[]} */ const listeners = [];
  return {
    mount() {
      for (const { id, mount } of panels) {
        /** @param {OnBusy} cb */
        const onBusy = (cb) => {
          const entry = { id, cb };
          followers.push(entry);
          return () => {
            const at = followers.indexOf(entry);
            if (at >= 0) followers.splice(at, 1);
          };
        };
        try {
          const onSaved = mount(/** @type {Context} */ (/** @type {unknown} */ ({ ...base, onBusy })));
          if (typeof onSaved === 'function') listeners.push({ id, onSaved });
        } catch (error) {
          console.error(`Panel "${id}" failed to mount.`, error);
        }
      }
    },
    /** @param {boolean} busy */
    busy(busy) {
      for (const { id, cb } of [...followers]) {
        try { cb(busy); }
        catch (error) { console.error(`Panel "${id}" failed to follow busy.`, error); }
      }
    },
    /** @param {Draft} draft */
    saved(draft) {
      for (const { id, onSaved } of listeners) {
        try { onSaved(draft); }
        catch (error) { console.error(`Panel "${id}" failed to update.`, error); }
      }
    },
  };
}
