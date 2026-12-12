import { draftPayload, draftTooLarge, tooLargeWords } from '../model/draft-size.js';
import { checkRunning } from './bar.js';
import { frameAt } from './canvas-fit.js';
import { createFieldLedger, unlisted } from './field-ledger.js';
import { mountLiveLink } from './live-link.js';
import { mountConflict } from './standalone-conflict.js';
import { mountStandaloneHistory } from './standalone-history.js';
import { mountStandaloneProof, UNCHECKED } from './standalone-proof.js';
import { mountReset } from './standalone-reset.js';
import { createSaveState, requestStandalone } from './standalone-save-state.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ status: 'pass' | 'fail', rev: string | number, [key: string]: unknown }} ProofBundle */
/** @typedef {import('../ops/patch-block.js').PatchBlockOp} PatchBlockOp */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ id?: string, section: Section, rev: string, fields?: DocField[], start?: boolean }} Draft */
/** @typedef {'save' | 'reset' | 'restore' | 'load'} SaveKind */
/** @typedef {(draft: Draft) => void} OnSaved */
/** @typedef {(busy: boolean) => void} OnBusy */
/**
 * @typedef {HTMLElement & {
 *   readOnly: boolean, rev: string, frame: string, section: Section | null, selected: string[],
 *   fields?: import('../model/bound-display.js').FieldTitles,
 *   apply: (op: PatchBlockOp, label?: string) => boolean, focusBlock: (id: string) => boolean,
 *   setProof: (bundle: ProofBundle | null) => void, isProofClean: () => boolean
 * }} ShellEditor
 */
/**
 * @template {ShellEditor} Editor
 * @typedef {{ doc: Document, editor: Editor, details: Element, inspector: Element, nav: Element,
 *   getDraft: () => Draft | undefined, isBusy: () => boolean, onBusy: (cb: OnBusy) => () => void,
 *   setFields: (fields: DocField[]) => void }} PanelContext
 */
/**
 * Mounts optional panels in order before fetching the draft. A mount can return a listener for
 * the initial draft, successful saves and resets.
 * Busy is the shell's lock: true until the first draft loads (and for good if it fails) and while a
 * save or reset runs; panels disable their controls while it holds. `isBusy()` reads it,
 * `onBusy(cb)` calls cb(busy) on each change (not at once) and returns an unsubscribe. The draft's document field
 * list goes with each save: a loaded draft sets it, and `setFields` replaces it for the next save.
 * @template {ShellEditor} Editor
 * @param {Editor} el
 * @param {ReadonlyArray<{ id: string, mount: (ctx: PanelContext<Editor>) => OnSaved | void }>} [panels]
 * @param {import('./standalone-proof.js').ShowIssue} [showIssue]
 * @param {() => Promise<unknown>} [checkImages] loads the saved page's images while Check page runs, so the Proof
 *   counts those readers won't see; the result waits for it
 */
export async function bootStandalone(el, panels = [], showIssue = (id) => { el.focusBlock(id); },
  checkImages = async () => {}) {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  const byId = (id) => doc.getElementById(id);
  mountLiveLink(doc);
  const { showProof, showBundle, showFocused, showPublished, showEmpty, showHeld } =
    mountStandaloneProof(doc, showIssue);
  const stale = 'Draft changed since the last check. Run Check page again.';
  /** @type {Draft} */
  let saved;
  /** @type {number | undefined} the blocks of the starting page, once a draft has been it */
  let startBlocks;
  const ledger = createFieldLedger();
  const history = mountStandaloneHistory(el, ledger);
  const retry = byId('retry-save');
  const saveState = createSaveState(el, retry, byId('draft-error'));
  let saving = false;
  let busy = true;
  /** @type {{ id: string, cb: OnBusy }[]} */
  const busySubscribers = [];
  let runId = 0;
  const conflict = mountConflict(el, retry,
    { load: () => save(null, 'load'), saved: () => saved, hold: showHeld });
  const reset = mountReset(doc, {
    isBusy: () => !saved || saving || saveState.conflicted,
    isStart: () => Boolean(saved?.start) && !saveState.hasError,
    startBlocks: () => startBlocks,
    current: () => el.section && { section: el.section, fields: el.fields },
    reset: () => save(null),
    restore: (kept) => save(kept.section, 'restore', kept.fields),
    focusEditor: () => el.focus(),
  });

  function syncControls() {
    const locked = !saved || saving;
    el.toggleAttribute('draft-unsaved', saveState.hasError);
    conflict.sync(saveState.conflicted, locked);
    el.readOnly = locked;
    history?.sync(locked);
    if (locked !== busy) {
      busy = locked;
      for (const { id, cb } of [...busySubscribers]) {
        try { cb(busy); }
        catch (error) { console.error(`Panel "${id}" failed to follow busy.`, error); }
      }
    }
    byId('check').toggleAttribute('disabled', locked || saveState.hasError);
    // A conflict ends Undo reset and its Redo: either would go over the newer version (standalone-conflict.js).
    if (saveState.conflicted) reset.edited();
    reset.sync(locked);
    saveState.syncRetry(locked);
  }

  /** @param {Draft} draft */
  function setDraft(draft, replace = true) {
    saved = draft;
    showEmpty(!draft.section.blocks.length);
    if (draft.start) startBlocks = draft.section.blocks.length;
    if (replace) ledger.clear();
    el.fields = draft.fields;
    if (replace) el.section = draft.section;
    el.rev = draft.rev;
  }

  /** A save PUTs `section`, a reset POSTs this tab's rev, a restore PUTs the page a reset replaced, with its fields,
   * and a load GETs the server's page after a conflict.
   * @param {Section | null} section @param {SaveKind} [kind] */
  async function save(section, kind = section ? 'save' : 'reset', fields = el.fields) {
    saving = true;
    syncControls();
    const isSave = kind === 'save';
    saveState.start(isSave);
    if (runId) {
      runId += 1;
      // A new version: Publish request says to run Check page, not that the last one couldn't.
      checkRunning(doc.querySelector('[data-slot=agility-publish]'), false);
      el.setProof(null);
      showProof(UNCHECKED, stale);
    }
    /** @type {Draft | undefined} */
    let draft;
    try {
      // An Undo reset names the bound fields its page lacked, so the server keeps them out as that page had them.
      const missing = isSave ? ledger.gone : unlisted(section, fields);
      const payload = section ? draftPayload(section, fields, saved.rev, missing) : undefined;
      if (section && draftTooLarge(payload)) throw new Error(tooLargeWords(section, saved.section));
      // A reset sends this tab's rev, as a save does, so one over a newer version is refused.
      const next = kind === 'load' ? await requestStandalone('/api/draft') : await requestStandalone(
        section ? '/api/draft' : '/api/reset', { method: section ? 'PUT' : 'POST',
          headers: { 'content-type': 'application/json' }, body: payload ?? JSON.stringify({ rev: saved.rev }) });
      // Reset, Undo reset and Load end the Undo steps too; the reset status line already says what the page now holds.
      if (!isSave) history?.drop(saved);
      setDraft(next, !isSave);
      const note = isSave ? history?.save(next) : undefined;
      draft = next;
      saveState.succeeded();
      if (isSave) reset.edited(note);
    } catch (error) {
      if (isSave && runId) showProof(UNCHECKED);
      saveState.failed(error, kind);
    } finally {
      saving = false;
      syncControls();
    }
    if (draft) notifySaved(draft);
    return draft;
  }

  // The first frame takes the width bar's rule (canvas-fit.js), Wide only from 48em in the editor's text, which the
  // canvas shares: at 200 % text a media query's 768 px painted Wide until the bar re-picked Compact.
  el.frame = frameAt(win.innerWidth, el);
  el.addEventListener('bp-agility:ops', (event) => {
    if (!saved || saving || saveState.conflicted) return;
    const section = el.section;
    if (!section) return;
    // an Undo takes out the fields its edit added, a Redo brings them back (field-ledger.js), in this same save
    el.fields = ledger.settle(el.fields, section, /** @type {CustomEvent} */ (event).detail?.history);
    void save(section);
  });
  el.addEventListener('bp-agility:error', (event) => {
    const message = /** @type {CustomEvent} */ (event).detail.message;
    saveState.showEditorError(message);
  });
  retry.addEventListener('action', () => {
    if (!saveState.hasError || !saved || saving || saveState.conflicted) return;
    const section = el.section;
    if (section) void save(section);
  });
  async function checkPage() {
    if (!saved || saving || saveState.hasError) return;
    const run = ++runId;
    const publish = /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-publish]'));
    checkRunning(publish, true);
    let failed = false;
    el.setProof(null);
    showProof('Checking', 'Checking Web at 5 widths…');
    // The result takes focus from Check page, as a publish request's does; focus the author moved elsewhere stays.
    const show = (/** @type {() => void} */ write) => {
      const active = doc.activeElement;
      if (!active || active === doc.body || byId('check').contains(active)) showFocused(write);
      else write();
    };
    try {
      const images = checkImages().catch(() => {});
      const result = await requestStandalone('/api/proof', { method: 'POST' });
      await images;
      if (run !== runId) return;
      const { bundle } = result;
      if (String(bundle.rev) !== saved.rev || saved.rev !== el.rev) return showProof(UNCHECKED, stale);
      show(() => showBundle(saved, result));
      el.setProof(bundle);
    } catch (error) {
      // Not the save's words: the author pressed Check page, and this version wasn't checked.
      const why = error.cause instanceof TypeError
        ? 'Check page couldn’t reach the editor’s server, so this version wasn’t checked. Try again.'
        : `This version wasn’t checked. ${error.message}`;
      // Nothing was checked, so it isn't blocked: "Blocked" names problems in the page.
      failed = true;
      if (run === runId) show(() => showProof('Couldn’t check', why));
    } finally {
      if (run === runId) checkRunning(publish, false, failed);
    }
  }
  byId('check').addEventListener('action', (event) => {
    /** @type {CustomEvent} */ (event).detail.waitUntil(checkPage());
  });

  el.addEventListener('bp-agility:publish-request', (event) => {
    const rev = /** @type {CustomEvent} */ (event).detail?.rev;
    if (event.target !== el || el.readOnly || rev !== saved?.rev || rev !== el.rev || !el.isProofClean()) return;
    // The layout result stays; the status region does not change, so moving focus announces it once.
    showPublished();
    byId('proof-status').focus();
  });

  const base = {
    doc, editor: el, details: doc.querySelector('.details'), inspector: doc.querySelector('.inspector'),
    nav: doc.querySelector('.top nav'),
    getDraft: () => saved, isBusy: () => busy,
    setFields: (list) => { ledger.note(el.fields, list); el.fields = list; },
  };
  /** @type {{ id: string, onSaved: OnSaved }[]} */
  const listeners = [];
  for (const { id, mount } of panels) {
    /** @param {OnBusy} cb */
    const onBusy = (cb) => {
      const entry = { id, cb };
      busySubscribers.push(entry);
      return () => {
        const at = busySubscribers.indexOf(entry);
        if (at >= 0) busySubscribers.splice(at, 1);
      };
    };
    try {
      const onSaved = mount({ ...base, onBusy });
      if (typeof onSaved === 'function') listeners.push({ id, onSaved });
    } catch (error) {
      console.error(`Panel "${id}" failed to mount.`, error);
    }
  }

  /** @param {Draft} draft */
  function notifySaved(draft) {
    for (const { id, onSaved } of listeners) {
      try { onSaved(draft); }
      catch (error) { console.error(`Panel "${id}" failed to update.`, error); }
    }
  }

  try {
    setDraft(await requestStandalone('/api/draft'));
    const note = history?.load(saved);
    if (note) reset.note(note);
    syncControls();
    notifySaved(saved);
  } catch (error) {
    saveState.showEditorError(error.message);
  }
}
