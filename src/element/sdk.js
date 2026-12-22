import { barkparkDraft } from '../chrome/barkpark-draft.js';
import { SAY, stopped } from '../chrome/barkpark-publish-answer.js';
import { mountUndoKeys } from '../chrome/bar.js';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { mountPlaceFields } from '../chrome/block-inspector-place.js';
import { createFieldLedger } from '../chrome/field-ledger.js';
import { FRAME_WIDTHS, mountViewport } from '../chrome/viewport-mount.js';
import { createM1Page } from '../model/m1-page.js';
import { sameData } from '../ops/collection-fields.js';
import { openWords } from './open-words.js';

export { mountPublishPanel } from '../chrome/publish-panel.js';
export { portableParagraph } from '../model/paragraph-runs.js';

/** @typedef {import('../chrome/barkpark-draft.js').Draft} Draft */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {import('../chrome/barkpark-publish.js').Review} Review */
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
  let busy = false;
  /** A review or a publish that is on its way. @type {Promise<unknown> | undefined} */ let asking;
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
  const unsaved = () => !lifetime.signal.aborted && (dirty() || open.changed || unconfirmed || sending);
  let told = String([false, false]);
  /** Says once that `typing` or `unsaved` has turned: by an edit, words in an open editor, or an answer. */
  function tell() {
    const now = String([open.changed, unsaved()]);
    if (lifetime.signal.aborted || now === told) return;
    told = now;
    editor.dispatchEvent(new CustomEvent('bp-agility:unsaved', { bubbles: true }));
  }
  editor.addEventListener('bp-agility:ops', tell);
  /** Why this page can't be published now. The bar's Publish request waits for a clean check of this very version, and
   * so does this. A review says itself that there is nothing to publish. */
  function publishable() {
    if (!store) throw new Error('Only a page in Barkpark can be published.');
    if (unsaved()) throw stopped('unsaved', SAY.unsaved);
    if (editing()) throw stopped('unsaved', `${SAY.closeFirst} Nothing was published.`);
    if (editor.readOnly) throw stopped('unchecked', `${SAY.readOnly} Nothing was published.`);
    if (saved.draft && !editor.isProofClean()) throw stopped('unchecked', SAY.unchecked);
  }
  /** After a publish without an answer: asks Barkpark before anything is said to stop this one.
   * @param {string} kind @param {Review | undefined} seen @param {AbortSignal} signal */
  async function askFirst(kind, seen, signal) {
    // One that nothing stops asks by itself.
    if (kind === 'publish') try { return publishable(); } catch { /* It is thrown again below, if it still holds. */ }
    saved = await store.settle(saved, signal);
    if (!dirty()) editor.rev = saved.rev;
    if (store.lost(saved) || (kind === 'publish' && store.settled(seen))) return;
    if (saved.draft === false && unsaved()) throw stopped('unsaved', SAY.landed);
    publishable();
  }
  // A save acknowledges only its own snapshot. Editing may continue while the request is in flight.
  /** @param {'load' | 'save' | 'review' | 'publish'} kind @param {AbortSignal} [signal] @param {boolean} [discard]
   * @param {Review} [seen] @returns {Promise<any>} */
  async function request(kind, signal, discard = false, seen) {
    // An autosave may come while the author looks or publishes. It waits its turn, rather than fail.
    if (kind === 'save') while (asking) await asking.catch(() => {});
    if (busy) throw new Error('A draft request is already in progress.');
    const pending = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
    pending.throwIfAborted();
    const before = structuredClone(current());
    const asks = kind === 'review' || kind === 'publish';
    const check = () => {
      // After a publish without an answer, nothing is said about it before Barkpark has been asked.
      if (asks) return store?.unsettled(saved) ? undefined : publishable();
      if (editing())
        throw new Error('Apply or cancel the paragraph edit first.');
      if (kind === 'load' && ((!discard && (dirty() || open.changed)) || !sameData(current(), before)))
        throw new Error('Save your changes before reopening.');
    };
    check();
    busy = true;
    sending = kind === 'save' && !sameData(before, baseline);
    try {
      if (kind === 'load') {
        const draft = store ? await store.load(pending) : saved;
        pending.throwIfAborted();
        check();
        load(draft);
        syncLayout();
        saved = draft;
        baseline = structuredClone(current());
      } else if (asks) {
        if (store.unsettled(saved)) await askFirst(kind, seen, pending);
        if (kind === 'review') {
          const review = await store.review(saved, pending);
          publishable();
          return review;
        }
        // Words written while it is on its way stay unsaved, and are saved as a new draft of what is public then.
        saved = await store.publish(saved, seen, pending);
        if (!dirty()) editor.rev = saved.rev;
      } else {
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
      busy = sending = false;
      tell();
    }
  }

  /** @param {AbortSignal} [signal] @returns {Promise<Review>} */
  function reviewPublish(signal) {
    return ask(request('review', signal));
  }
  /** @template T @param {Promise<T>} answer */
  function ask(answer) {
    const now = asking = answer.finally(() => { if (asking === now) asking = undefined; });
    return now;
  }
  /** @type {{ seen: Review, answer: Promise<Draft> } | undefined} */ let publishing;
  /** Two presses on the same review are one publish. @param {Review} seen @param {AbortSignal} [signal] */
  function publish(seen, signal) {
    if (publishing && publishing.seen === seen) return publishing.answer;
    const answer = ask(request('publish', signal, false, seen).finally(() => {
      if (publishing?.answer === answer) publishing = undefined;
    }));
    if (!publishing) publishing = { seen, answer };
    return answer;
  }

  return {
    editor, undo, redo,
    get editing() { return editing(); },
    get dirty() { return dirty(); },
    /** Whether this is the published page, without a draft. The first save of a change makes the draft. */
    get published() { return Boolean(store) && saved.draft === false; },
    /** Whether an editor that is still open holds words that aren't in the document yet. */
    get typing() { return open.changed; },
    /** Whether leaving now could lose words: unsaved edits, words in an open editor, a changed page on its way to
     * Barkpark, or a save nobody confirmed. */
    get unsaved() { return unsaved(); },
    /** @param {AbortSignal} [signal] */
    save: signal => request('save', signal),
    /** What a publish would change for readers. Show it to the author before `publish`.
     * It publishes nothing. */
    reviewPublish,
    /** What to do before the page can be published, or why it can't be, in one sentence. '' when it can be tried. */
    get publishBlock() {
      if (!store) return 'Only a page in Barkpark can be published.';
      if (store.noDrafts) return SAY.noDrafts;
      if (unsaved()) return SAY.saveFirst;
      if (editing()) return SAY.closeFirst;
      if (saved.draft === false) return SAY.nothing;
      if (editor.readOnly) return SAY.readOnly;
      return editor.isProofClean() ? '' : SAY.checkFirst;
    },
    /** Whether nobody knows if the page was published. `reviewPublish` finds out, and publishes nothing. */
    get publishUnconfirmed() { return Boolean(store?.unsure(saved)); },
    /** Makes the page public, exactly as `review` showed it. Call it only when the author presses. */
    publish,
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
