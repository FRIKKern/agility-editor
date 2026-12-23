import { barkparkDraft } from '../chrome/barkpark-draft.js';
import { mountUndoKeys } from '../chrome/bar.js';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { mountPlaceFields } from '../chrome/block-inspector-place.js';
import { createFieldLedger } from '../chrome/field-ledger.js';
import { FRAME_WIDTHS, mountViewport } from '../chrome/viewport-mount.js';
import { createM1Page } from '../model/m1-page.js';
import { sameData } from '../ops/collection-fields.js';
import { holdsRecovered, openWords, RECOVERED } from './open-words.js';
import { publishApp, saveTurns } from './publish-app.js';

export { mountPublishPanel } from '../chrome/publish-panel.js';
export { portableParagraph } from '../model/paragraph-runs.js';

/** @typedef {import('../chrome/barkpark-draft.js').Draft} Draft */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{section?: Draft['section'], fields?: DocField[], values?: Draft['values'],
 *   barkpark?: Parameters<typeof barkparkDraft>[0], signal?: AbortSignal}} Options */

let nextPanel = 0;

/** Mount one local editor, optionally seeded from a page in Barkpark.
 * @param {Element} container @param {Options} [options] */
export async function mountAgilityEditor(container, options = {}) {
  const { barkpark, section, fields, values, signal } = options;
  if (barkpark && (section || fields || values)) throw new Error('Choose a local section or a Barkpark draft.');
  const store = barkpark && barkparkDraft(barkpark);
  signal?.throwIfAborted();
  const { BpAgility } = await import('./bp-agility.js');
  /** @type {Draft} */
  let saved = store ? await store.load(signal) : structuredClone({ section: section ?? createM1Page(),
    fields, values: values ?? {}, rev: '0' });
  signal?.throwIfAborted();
  if (!container.isConnected) throw new Error('Connect the editor container before mounting.');
  const doc = container.ownerDocument;
  const root = doc.createElement('div');
  root.dataset.slot = 'agility-workspace';
  const element = doc.createElement('bp-agility');
  if (!(element instanceof BpAgility)) throw new Error('Mount in the document where bp-agility is registered.');
  const editor = element;
  const layout = doc.createElement('div');
  const panelId = `agility-fields-${++nextPanel}`;
  const ledger = createFieldLedger();
  const lifetime = new AbortController();
  /** The request on its way. It ends without saying how. @type {Promise<void> | null} */ let busy = null;
  /** Whether that request is a review or a publish. */ let publishing = false;
  /** @type {ReturnType<typeof mountBindingPanel>} */
  let binding;
  function load(draft) {
    binding?.destroy();
    editor.section = draft.section;
    if (!editor.section) throw new Error('Invalid editor section.');
    editor.rev = draft.rev;
    editor.values = structuredClone(draft.values ?? {});
    editor.fields = structuredClone(draft.fields ?? []);
    binding = mountBindingPanel(editor, root, {
      panelId,
      onFields(list) {
        ledger.note(editor.fields, list);
        editor.fields = list;
      },
    });
    binding.load(draft);
    ledger.clear();
  }

  root.append(editor, layout);
  container.append(root);
  const undo = () => editor.undo(), redo = () => editor.redo();
  mountUndoKeys(root, undo, redo);
  /** @type {ReturnType<typeof mountPlaceFields>} */ let syncLayout;
  /** @type {ReturnType<typeof mountViewport>} */ let viewport;
  try {
    load(saved);
    syncLayout = mountPlaceFields(doc, editor, layout, () => editor.readOnly);
    viewport = mountViewport(editor, { parent: editor.querySelector('[data-slot=agility-bar]') });
  } catch (error) {
    binding?.destroy();
    root.remove();
    throw error;
  }
  editor.addEventListener('bp-agility:ops', event => {
    const side = /** @type {CustomEvent} */ (event).detail.history;
    const list = ledger.settle(editor.fields, editor.section, side);
    if (list !== editor.fields) {
      editor.fields = list;
      binding.setFields(list);
    }
  });

  const current = () => ({ section: editor.section, fields: binding.fields, values: editor.values });
  let baseline = structuredClone(current());
  const editing = () => Boolean(editor.querySelector('[aria-label="Edit paragraph"][role=group]'));
  const dirty = () => !sameData(current(), baseline);
  const open = openWords(root, () => tell());
  // Whether a save may have reached Barkpark although no answer came back.
  let unconfirmed = false;
  // Whether a changed page is on its way. Undone or not, Barkpark may hold it until the answer says otherwise.
  let sending = false;
  // While another page is put in, a text that was open is neither in its box nor in Recovered text yet.
  let opening = false;
  const unsaved = () => !lifetime.signal.aborted && (dirty() || open.changed || unconfirmed || sending);
  const canvas = /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot="agility-canvas"]'));
  /** For the host, before it lets go of the editor: also texts that lost their place on the page. No save, reopening or
   * publish can do anything about those, so they hold up none. */
  const losable = () => unsaved() || (!lifetime.signal.aborted && holdsRecovered(canvas));
  let told = String([false, false, false]);
  /** Says once that `typing`, `toSave` or `unsaved` has turned: by an edit, words in an open editor, or an answer. */
  function tell() {
    const now = String([open.changed, unsaved(), losable()]);
    if (opening || lifetime.signal.aborted || now === told) return;
    told = now;
    editor.dispatchEvent(new CustomEvent('bp-agility:unsaved', { bubbles: true }));
  }
  editor.addEventListener('bp-agility:ops', tell);
  canvas?.addEventListener(RECOVERED, tell);
  // A save acknowledges only its own snapshot. Editing may continue while the request is in flight.
  /** @param {'load' | 'save' | 'ask'} kind @param {AbortSignal} [signal] @param {boolean} [discard]
   * @param {(signal: AbortSignal) => Promise<any>} [work] what 'ask' does (publish-app.js) @returns {Promise<any>} */
  async function request(kind, signal, discard = false, work = undefined) {
    // An autosave may come while the author publishes. It waits its turn, rather than fail. A publish that waits itself
    // holds up no save, or they could wait for each other.
    if (kind === 'save') while (publishing) await busy;
    // The author may press Publish while the page is saved or opened. That waits too, and is then about what came.
    while (work && (busy || saves.pending)) await busy;
    if (busy || (kind !== 'save' && saves.pending)) throw new Error('A draft request is already in progress.');
    const pending = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
    pending.throwIfAborted();
    const before = structuredClone(current());
    const check = () => {
      if (work) return;
      if (editing())
        throw new Error('Apply or cancel the paragraph edit first.');
      if (kind === 'load' && ((!discard && (dirty() || open.changed)) || !sameData(current(), before)))
        throw new Error('Save your changes before reopening.');
    };
    check();
    let over = () => {};
    busy = new Promise(done => { over = done; });
    publishing = Boolean(work);
    sending = kind === 'save' && !sameData(before, baseline);
    try {
      if (kind === 'load') {
        const draft = store ? await store.load(pending) : saved;
        pending.throwIfAborted();
        check();
        opening = true;
        load(draft);
        syncLayout();
        saved = draft;
        baseline = structuredClone(current());
        await null; // the text has got there now, and the app hears only where it all ends
      } else if (work) return await work(pending);
      else {
        const next = { ...saved, ...before, sections: [before.section, ...(saved.sections ?? []).slice(1)] };
        const receipt = store ? await store.save(next, pending) : { ...next, rev: editor.rev };
        pending.throwIfAborted();
        saved = receipt;
        baseline = before;
        if (!dirty()) editor.rev = saved.rev;
      }
      unconfirmed = false;
      return structuredClone(saved);
    } catch (error) {
      if (kind === 'save' && error.unconfirmed) unconfirmed = true;
      throw error;
    } finally {
      busy = null;
      publishing = sending = opening = false;
      over();
      tell();
      // Also one that failed may have found out what became of the last publish, and so may a save.
      if (!lifetime.signal.aborted && (kind === 'load' || publisher.landed))
        editor.dispatchEvent(new CustomEvent('bp-agility:reopen', { bubbles: true }));
    }
  }

  const saves = saveTurns(signal => request('save', signal),
    () => lifetime.signal.aborted || editing() || unsaved() ? null : saved);
  const publisher = publishApp({ store, editor, unsaved, editing, page: () => saved,
    // Words written while it was on its way stay unsaved, and are saved as a new draft of what is public then.
    keep(page) { saved = page; if (!dirty()) editor.rev = saved.rev; },
    request: (work, signal) => request('ask', signal, false, work) });

  return {
    editor, undo, redo,
    get editing() { return editing(); },
    get dirty() { return dirty(); },
    /** Whether this is the published page, without a draft. The first save of a change makes the draft. */
    get published() { return Boolean(store) && (saved.draft === false || publisher.landed); },
    /** Whether an editor that is still open holds words that aren't in the document yet. */
    get typing() { return open.changed; },
    /** Whether leaving now could lose words: unsaved edits, words in an open editor, a changed page on its way to
     * Barkpark, a save nobody confirmed, or a text in Recovered text that is neither copied nor removed. */
    get unsaved() { return losable(); },
    /** Whether there is something to save: as `unsaved`, but for the texts no save can take. */
    get toSave() { return unsaved(); },
    /** While a save is on its way, all calls share one that starts after it. */
    save: saves.save,
    /** The step before publishing: `first` when readers can't see the page yet. It publishes nothing. */
    reviewPublish: publisher.review,
    /** What to do before the page can be published, or why it can't be, in one sentence. '' when it can be tried. */
    get publishBlock() { return publisher.block; },
    /** Whether nobody knows if the page was published. */
    get publishUnconfirmed() { return publisher.unconfirmed; },
    /** Whether the author's last publish is known to have worked, and is the version shown. */
    get publishLanded() { return publisher.landed; },
    /** Makes the page public, as it was when `review` was made. Call it only when the author presses. */
    publish: publisher.publish,
    /** @param {{signal?: AbortSignal, discard?: boolean}} [options] */
    reopen: ({ signal, discard } = {}) => request('load', signal, discard),
    /** @param {'wide' | 'compact' | number} size */
    setViewport(size) {
      const changed = viewport.setWidth(typeof size === 'number' ? size : FRAME_WIDTHS.get(size));
      if (changed) syncLayout();
      return changed;
    },
    destroy() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      open.destroy();
      binding.destroy();
      viewport.destroy();
      root.remove();
    },
  };
}
