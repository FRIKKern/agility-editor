import { barkparkDraft } from '../chrome/barkpark-draft.js';
import { mountBarKeys } from '../chrome/bar-keys.js';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { mountPlaceFields } from '../chrome/block-inspector-place.js';
import { createFieldLedger } from '../chrome/field-ledger.js';
import { FRAME_WIDTHS, mountViewport } from '../chrome/viewport-mount.js';
import { sameData } from '../ops/collection-fields.js';
import {
  checkGiven, holdsEditor, invalidSection, localPage, nextTask, refuseSecond, setHeadings, takenOut,
  tellWithoutParts, tellWithoutStyles, wrongSignal,
} from './host-check.js';
import { takeRev } from './lost-step.js';
import { keepsPage, OPEN, openWords, tellTurns, typedBeside } from './open-words.js';
import { publishApp, saveTurns } from './publish-app.js';

export { mountPublishPanel } from '../chrome/publish-panel.js';
export { portableParagraph } from '../model/paragraph-runs.js';

/** @typedef {import('../chrome/barkpark-draft.js').Draft} Draft */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{section?: Draft['section'], fields?: DocField[], values?: Draft['values'],
 *   barkpark?: Parameters<typeof barkparkDraft>[0], signal?: AbortSignal,
 *   headings?: import('../model/heading-sizes.js').Headings}} Options */

let nextPanel = 0;

/** Mount one local editor, optionally seeded from a page in Barkpark.
 * @param {Element} container @param {Options} [options] */
export async function mountAgilityEditor(container, options = {}) {
  const headings = checkGiven(container, options);
  const { barkpark, section, fields, values, signal } = options;
  if (barkpark && (section || fields || values)) throw new Error('Choose a local section or a Barkpark draft.');
  const store = barkpark ? barkparkDraft(barkpark) : undefined;
  signal?.throwIfAborted();
  const { BpAgility } = await import('./bp-agility.js');
  /** @type {Draft} */
  let saved = store ? await store.load(signal).catch(error => { signal?.throwIfAborted(); throw error; })
    : localPage(options);
  if (holdsEditor(container)) await nextTask();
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
    if (!editor.section) throw invalidSection(draft.section);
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
  refuseSecond(container);
  container.append(root);
  const undo = () => editor.undo(), redo = () => editor.redo();
  mountBarKeys(root, editor);
  /** @type {ReturnType<typeof mountPlaceFields>} */ let syncLayout;
  /** @type {ReturnType<typeof mountViewport>} */ let viewport;
  try {
    load(saved);
    syncLayout = mountPlaceFields(doc, editor, layout, () => editor.readOnly);
    viewport = mountViewport(editor, { parent: editor.querySelector('[data-slot=agility-bar]') });
    setHeadings(editor, headings);
  } catch (error) {
    binding?.destroy();
    root.remove();
    throw error;
  }
  tellWithoutStyles(editor);
  tellWithoutParts(editor);
  editor.addEventListener('bp-agility:ops', ev => {
    const side = /** @type {CustomEvent} */ (ev).detail.history;
    const list = ledger.settle(editor.fields, editor.section, side, editor);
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
  // A changed page is on its way. Undone or not, Barkpark may hold it until the answer says otherwise.
  let sending = false;
  // A save was refused, as "Edit paragraph" was open. The app hears when it can try again.
  let refused = false;
  // What a save can help with. It takes nothing typed beside the page.
  const toSave = () => !lifetime.signal.aborted && (dirty() || open.changed || unconfirmed || sending);
  const beside = typedBeside(root, layout, lifetime.signal, () => tell(), () => binding.host, syncLayout.written);
  const unsaved = () => toSave() || Boolean(beside.first);
  const tell = tellTurns(editor, lifetime.signal, () => [open.changed, toSave(), ...beside.each]);
  editor.addEventListener('bp-agility:ops', () => tell());
  editor.addEventListener('bp-agility:form-closed', () => { tell(refused); refused = false; });
  // A save acknowledges only its own snapshot. The author may write on meanwhile.
  /** @param {'load' | 'save' | 'ask'} kind @param {AbortSignal} [signal] @param {boolean} [discard]
   * @param {(signal: AbortSignal) => Promise<any>} [work] what 'ask' does (publish-app.js) @returns {Promise<any>} */
  async function request(kind, signal, discard = false, work = undefined) {
    // An autosave waits while the author publishes. A publish that waits holds up no save, or both could wait forever.
    if (kind === 'save') while (publishing) await busy;
    // Publish, pressed while the page is saved or opened, waits too, and is then about what came.
    while (work && (busy || saves.pending)) await busy;
    if (busy || (kind !== 'save' && saves.pending)) throw new Error('A draft request is already in progress.');
    const pending = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
    pending.throwIfAborted();
    let before = structuredClone(current());
    const start = { ...open.text, written: discard && beside.written };
    const check = () => {
      if (work) return;
      refused = kind === 'save' && editing();
      if (editing()) throw new Error('Apply or cancel the paragraph edit first.');
      if (kind === 'save') return;
      const why = keepsPage(open, beside, start, { discard, dirty: dirty(), moved: !sameData(current(), before) });
      if (why) throw new Error(why);
    };
    check();
    let over = () => {}, turned = kind === 'load';
    busy = new Promise(done => { over = done; });
    publishing = Boolean(work);
    sending = kind === 'save' && !sameData(before, baseline);
    try {
      if (kind === 'load') {
        if (discard) syncLayout.watch(true);
        const draft = store ? await store.load(pending) : saved;
        pending.throwIfAborted();
        check();
        // End as on blur, before the next key or autosave.
        if (discard) {
          open.endText();
          await null;
          if (open.changed) throw new Error(OPEN);
          before = structuredClone(current());
        }
        load(draft);
        syncLayout();
        saved = draft;
        baseline = structuredClone(current());
      } else if (work) return await work(pending);
      else {
        const next = { ...saved, ...before, sections: [before.section, ...(saved.sections ?? []).slice(1)] };
        const receipt = store ? await store.save(next, pending) : { ...next, rev: editor.rev };
        pending.throwIfAborted();
        saved = receipt;
        baseline = before;
        if (!dirty()) takeRev(editor, saved.rev);
      }
      unconfirmed = false;
      // What was thrown away, taken in the same step as the page is replaced.
      return { ...structuredClone(saved), ...(kind === 'load' && discard && { discarded: takenOut(before) }) };
    } catch (error) {
      if (kind === 'save' && error.unconfirmed) unconfirmed = true;
      if (kind === 'load') lifetime.signal.throwIfAborted();
      // The draft gave way to the published page: the author's words stand on that, and no earlier answer is awaited.
      if (error.hear) {
        saved = { ...saved, draft: false, rev: error.rev };
        unconfirmed = false;
        turned = true;
      }
      throw error;
    } finally {
      if (discard) syncLayout.watch(false);
      busy = null;
      publishing = sending = false;
      over();
      tell();
      // Also one that failed may have found out what became of the last publish, and so may a save.
      if (!lifetime.signal.aborted && (turned || publisher.landed))
        editor.dispatchEvent(new CustomEvent('bp-agility:reopen', { bubbles: true }));
    }
  }

  const saves = saveTurns(signal => request('save', signal),
    () => lifetime.signal.aborted || editing() || toSave() ? null : saved);
  const publisher = publishApp({ store, editor, toSave, beside, editing, page: () => saved,
    // Words written while it was on its way stay unsaved, and are saved as a new draft of what is public then.
    keep(page) { saved = page; if (!dirty()) takeRev(editor, saved.rev); },
    request: (work, signal) => request('ask', signal, false, work) });

  return {
    editor, undo, redo,
    get editing() { return editing(); },
    get dirty() { return dirty(); },
    /** Whether this is the published page, without a draft. The first save of a change makes the draft. */
    get published() { return Boolean(store) && (saved.draft === false || publisher.landed); },
    /** Whether an open editor holds words that aren't in the document yet. */
    get typing() { return open.changed; },
    /** Whether leaving now could lose words: unsaved edits, words in an open editor, numbers under Layout or
     * a new field not applied, a changed page on its way to Barkpark, or a save nobody confirmed. */
    get unsaved() { return unsaved(); },
    /** While a save is on its way, all calls share one that starts after it. */
    save: signal => wrongSignal(signal) ?? saves.save(signal),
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
    /** With `discard`, the answer has what was in the editor as `discarded`, for a second editor beside the page.
     * @param {{signal?: AbortSignal, discard?: boolean}} [options]
     * @returns {Promise<Draft & { discarded?: Pick<Options, 'section' | 'fields' | 'values'> }>} */
    reopen: ({ signal, discard } = {}) => wrongSignal(signal) ?? request('load', signal, discard),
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
