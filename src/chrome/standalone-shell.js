import { loadPaperEditor } from '../canvas/paper-editor.js';
import { draftPayload, draftTooLarge, tooLargeWords } from '../model/draft-size.js';
import { checkRunning } from './bar.js';
import { frameAt } from './canvas-fit.js';
import { createFieldLedger, unlisted } from './field-ledger.js';
import { mountLiveLink } from './live-link.js';
import { markSaving } from './save-lock.js';
import { mountConflict } from './standalone-conflict.js';
import { mountStandaloneHistory } from './standalone-history.js';
import { mountStandaloneProof, UNCHECKED } from './standalone-proof.js';
import { mountReset } from './standalone-reset.js';
import { createSaveState, notChecked, requestStandalone, sendDraft } from './standalone-save-state.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ status: 'pass' | 'fail', rev: string | number, [key: string]: unknown }} ProofBundle */
/** @typedef {import('../ops/patch-block.js').PatchBlockOp} PatchBlockOp */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ id?: string, section: Section, rev: string, fields?: DocField[], start?: boolean,
 *   watch?: boolean, values?: Record<string, unknown>, sections?: Section[],
 *   toFix?: import('../core/save-findings.js').ToFix }} Draft */
/** @typedef {'save' | 'reset' | 'restore' | 'load'} SaveKind */
/** @typedef {(draft: Draft) => void} OnSaved */
/** @typedef {(busy: boolean) => void} OnBusy */
/**
 * @typedef {HTMLElement & {
 *   readOnly: boolean, rev: string, frame: string, section: Section | null, selected: string[],
 *   values?: Record<string, unknown>, draftStore?: ReturnType<typeof import('./barkpark-draft.js').barkparkDraft>,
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
 * Mounts panels before fetching the draft. Listeners follow loads, saves, resets and agent edits.
 * Panels stay busy until the first successful load and during writes. onBusy returns an unsubscribe.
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
  const store = el.draftStore;
  const load = () => store ? store.load() : requestStandalone('/api/draft');
  const win = doc.defaultView;
  const byId = (id) => doc.getElementById(id);
  mountLiveLink(doc);
  loadPaperEditor(doc);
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
  /** @type {SaveKind | false} */ let saving = false;
  /** @type {{ section: Section, page?: number } | null} the page after the last step taken during a save */
  let more = null;
  /** @type {Section | null} */ let sending = null;
  let busy = true;
  /** @type {{ id: string, cb: OnBusy }[]} */
  const busySubscribers = [];
  let runId = 0;
  const conflict = mountConflict(el, retry,
    { load: () => save(null, 'load'), saved: () => saved, hold: showHeld });
  const reset = mountReset(doc, {
    isBusy: () => !!store || !saved || !!saving || saveState.conflicted,
    isStart: () => Boolean(saved?.start) && !saveState.hasError,
    startBlocks: () => startBlocks,
    current: () => el.section && { section: el.section, fields: el.fields, values: el.values },
    reset: () => save(null),
    restore: (kept) => save(kept.section, 'restore', kept.fields, kept.values),
    focusEditor: () => el.focus(),
  });

  function syncControls() {
    const locked = !saved || !!saving;
    el.toggleAttribute('draft-unsaved', saveState.hasError);
    conflict.sync(saveState.conflicted, locked);
    markSaving(el, saving && (saving === 'save' ? 'save' : 'load')); // save-lock.js
    history?.sync(locked, sending ?? undefined);
    if (locked !== busy) {
      busy = locked;
      for (const { id, cb } of [...busySubscribers]) {
        try { cb(busy); }
        catch (error) { console.error(`Panel "${id}" failed to follow busy.`, error); }
      }
    }
    byId('check').toggleAttribute('disabled', locked || saveState.hasError || !!store);
    if (saveState.conflicted) reset.edited();
    reset.sync(locked || !!store);
    saveState.syncRetry(locked);
  }

  /** @param {Draft} draft */
  function setDraft(draft, replace = true) {
    saved = draft;
    showEmpty(!draft.section.blocks.length);
    if (draft.start) startBlocks = draft.section.blocks.length;
    if (replace) ledger.clear();
    if (!more) el.fields = draft.fields;
    if (replace) { el.values = draft.values; el.section = draft.section; }
    el.rev = draft.rev;
    history?.watch(draft, (edit) => {
      if (saving || saveState.hasError || saved.rev !== edit.prevRev || !history.receive(edit)) return;
      invalidateProof();
      saved = { ...saved, section: el.section, rev: edit.rev, start: edit.start };
      reset.edited(history.save(saved));
      syncControls();
      notifySaved(saved);
    });
  }

  function invalidateProof() {
    if (runId) {
      runId += 1;
      checkRunning(doc.querySelector('[data-slot=agility-publish]'), false);
      el.setProof(null);
      showProof(UNCHECKED, stale);
    }
  }

  /** @param {Section | null} section @param {SaveKind} [kind] */
  async function save(section, kind = section ? 'save' : 'reset', fields = el.fields, values = el.values) {
    const handle = doc.activeElement?.closest?.('[data-resize=e]');
    const page = history?.page(), replaced = () => history?.page() !== page;
    saving = kind;
    sending = section;
    more = null;
    syncControls();
    const isSave = kind === 'save';
    saveState.start(isSave);
    invalidateProof();
    /** @type {Draft | undefined} */
    let draft;
    try {
      const missing = isSave ? ledger.gone : unlisted(section, fields);
      const payload = section ? draftPayload(section, fields, saved.rev, missing, values) : undefined;
      if (section && draftTooLarge(payload)) throw new Error(tooLargeWords(section, saved.section));
      const next = kind === 'load' ? await load() : store
        ? await store.save({ ...saved, section, fields: /** @type {DocField[]} */ (fields), values })
        : await sendDraft(section, payload ?? JSON.stringify({ rev: saved.rev }));
      if (replaced()) throw new Error('Another page');
      if (!isSave) history?.drop(saved);
      setDraft(next, !isSave);
      const note = isSave ? history?.save(next) : undefined;
      draft = next;
      // Until the last of them is stored, the page isn't saved, and an error isn't over.
      if (!more) saveState.succeeded(next.toFix);
      if (isSave) reset.edited(note);
    } catch (error) {
      if (isSave && runId) showProof(UNCHECKED);
      if (replaced()) saveState.forget(); // The answer was to the page before.
      else saveState.failed(error, kind);
    } finally {
      saving = more && more.page === history?.page() && (draft || replaced()) ? 'save' : false;
      syncControls();
      if (handle && doc.activeElement === doc.body && el.contains(handle)) {
        /** @type {HTMLElement} */ (handle).focus({ preventScroll: true });
      }
    }
    if (saving) return save(more.section);
    if (draft) notifySaved(draft);
    return draft;
  }

  el.frame = frameAt(win.innerWidth, el);
  el.addEventListener('bp-agility:ops', (event) => {
    if (!saved || (saving && saving !== 'save') || saveState.conflicted) return;
    const section = el.section;
    if (!section) return;
    el.fields = ledger.settle(el.fields, section, /** @type {CustomEvent} */ (event).detail?.history);
    if (saving) more = { section, page: history?.page() };
    else void save(section);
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
    if (store || !saved || saving || saveState.hasError) return;
    const run = ++runId;
    const publish = /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-publish]'));
    checkRunning(publish, true);
    let failed = false;
    el.setProof(null);
    showProof('Checking', 'Checking Web at 5 widths…');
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
      failed = true;
      if (run === runId) show(() => showProof('Couldn’t check', notChecked(error)));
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
    showPublished();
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
    setDraft(await load());
    const note = history?.load(saved);
    el.readOnly = false; // The bar shows the kept steps then.
    if (note) reset.note(note);
    syncControls();
    notifySaved(saved);
  } catch (error) {
    saveState.showEditorError(error.message);
  }
}
