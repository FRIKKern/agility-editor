import { draftPayload, draftTooLarge, tooLargeWords } from '../model/draft-size.js';
import { checkRunning } from './bar.js';
import { frameAt } from './canvas-fit.js';
import { createFieldLedger, unlisted } from './field-ledger.js';
import { mountLiveLink } from './live-link.js';
import { markSaving } from './save-lock.js';
import { mountConflict } from './standalone-conflict.js';
import { mountStandaloneHistory } from './standalone-history.js';
import { mountPanels } from './standalone-panels.js';
import { mountStandaloneProof, UNCHECKED } from './standalone-proof.js';
import { mountReset, startWriting } from './standalone-reset.js';
import {
  createSaveState, draftSender, HOLDS_WHAT, inTime, limitOf, notChecked, requestStandalone, untouched,
} from './standalone-save-state.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ status: 'pass' | 'fail', rev: string | number, [key: string]: unknown }} ProofBundle */
/** @typedef {import('../ops/patch-block.js').PatchBlockOp} PatchBlockOp */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ id?: string, section: Section, rev: string, fields?: DocField[], start?: boolean,
 *   fresh?: boolean, watch?: boolean, values?: Record<string, unknown>, sections?: Section[],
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
  const load = (signal) => store ? store.load(signal) : requestStandalone('/api/draft', { signal });
  const win = doc.defaultView;
  const byId = (id) => doc.getElementById(id);
  mountLiveLink(doc);
  if (store) byId('check').toggleAttribute('data-no-check', true); // publish-why.js
  const { showProof, showBundle, showResult, showPublished, showEmpty, showHeld } =
    mountStandaloneProof(doc, showIssue);
  const stale = 'Draft changed since the last check. Run Check page again.';
  /** @type {Draft} */
  let saved;
  /** @type {number | undefined} the blocks of the page Reset gives, once a draft has been it */
  let startBlocks;
  const ledger = createFieldLedger();
  const history = mountStandaloneHistory(el, ledger);
  const retry = byId('retry-save');
  const saveState = createSaveState(el, retry, byId('draft-error'));
  /** @type {SaveKind | false} */ let saving = false;
  /** @type {{ section: Section, page?: number } | null} the page after the last step taken during a save */
  let more = null;
  let busy = true;
  let runId = 0;
  const sender = draftSender();
  const conflict = mountConflict(el, retry,
    { load: () => save(null, 'load'), saved: () => saved, hold: showHeld, kept: () => reset.kept,
      unclear: () => sender.unclear });
  const reset = mountReset(doc, {
    isBusy: () => !!store || !saved || !!saving || saveState.conflicted,
    isStart: () => Boolean(saved?.start) && !saveState.hasError,
    startBlocks: () => startBlocks,
    current: () => el.section && { section: el.section, fields: el.fields, values: el.values },
    reset: () => save(null),
    restore: (kept) => save(kept.section, 'restore', kept.fields, kept.values),
    focusEditor: () => el.focus(),
    isSaving: () => saving === 'save' && !saveState.conflicted,
    holds: () => el[HOLDS_WHAT]?.() ?? {},
  });

  const mounted = mountPanels(panels, {
    doc, editor: el, details: doc.querySelector('.details'), inspector: doc.querySelector('.inspector'),
    nav: doc.querySelector('.top nav'),
    getDraft: () => saved, isBusy: () => busy,
    setFields: (/** @type {DocField[]} */ list) => { ledger.note(el.fields, list); el.fields = list; },
  });

  function syncControls() {
    const locked = !saved || !!saving;
    el.toggleAttribute('draft-unsaved', saveState.hasError);
    conflict.sync(saveState.conflicted, locked);
    markSaving(el, saving && (saving === 'save' ? 'save' : 'load')); // save-lock.js
    history?.sync(locked);
    if (locked !== busy) {
      busy = locked;
      mounted.busy(busy);
    }
    byId('check').toggleAttribute('disabled', locked || saveState.hasError || !!store);
    if (saveState.conflicted) reset.stopped();
    reset.sync(locked || !!store || saveState.conflicted);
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
      saved = { ...saved, section: el.section, rev: edit.rev, start: edit.start, fresh: false };
      reset.edited(history.save(saved));
      syncControls();
      mounted.saved(saved);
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
    more = null;
    syncControls();
    const isSave = kind === 'save';
    saveState.start(kind);
    invalidateProof();
    /** @type {Draft | undefined} */
    let draft;
    try {
      const missing = isSave ? ledger.gone : unlisted(section, fields);
      const body = (/** @type {string} */ base) => section ? draftPayload(section, fields, base, missing, values)
        : JSON.stringify({ rev: base });
      const { rev } = saved, payload = body(rev);
      if (section && draftTooLarge(payload)) throw new Error(tooLargeWords(section, saved.section));
      if (kind !== 'load') history?.sending(kind, { section, fields, values });
      const next = kind === 'load' ? await inTime(load, limitOf(saved, el.section)) : store
        ? await store.save({ ...saved, section, fields: /** @type {DocField[]} */ (fields), values })
        : await sender.send(kind, { section, fields: /** @type {DocField[]} */ (fields), values }, saved,
          (base) => base === rev ? payload : body(base), (found) => { history?.onto(saved = found); });
      if (replaced()) throw new Error('Another page');
      sender.answered();
      if (!isSave) history?.drop(saved);
      setDraft(next, !isSave);
      if (kind === 'load') reset.drop();
      const note = isSave ? history?.save(next) : undefined;
      draft = next;
      // Until the last of them is stored, the page isn't saved, and an error isn't over.
      if (!more) saveState.succeeded(next.toFix);
      if (isSave) reset.edited(note);
    } catch (error) {
      if (isSave && runId) showProof(UNCHECKED);
      history?.failed(error);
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
    if (draft) mounted.saved(draft);
    return draft;
  }

  el.frame = frameAt(win.innerWidth, el);
  el.addEventListener('bp-agility:ops', (event) => {
    reset.changed();
    if (!saved || (saving && saving !== 'save') || saveState.conflicted) return;
    const section = el.section;
    if (!section) return;
    el.fields = ledger.settle(el.fields, section, /** @type {CustomEvent} */ (event).detail?.history, el);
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
    try {
      const images = checkImages().catch(() => {});
      const result = await requestStandalone('/api/proof', { method: 'POST' });
      await images;
      if (run !== runId) return;
      const { bundle } = result;
      if (String(bundle.rev) !== saved.rev && saved.start) {
        const now = await load();
        if (run !== runId) return;
        // The same page, under the version another server start gave it.
        if (untouched(now, saved)) {
          history?.save(saved = now);
          el.rev = now.rev;
        }
      }
      if (String(bundle.rev) !== saved.rev || saved.rev !== el.rev) return showProof(UNCHECKED, stale);
      showResult(() => showBundle(saved, result));
      el.setProof(bundle);
    } catch (error) {
      failed = true;
      if (run === runId) showResult(() => showProof('Couldn’t check', notChecked(error)));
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

  mounted.mount();

  try {
    markSaving(el, 'load');
    setDraft(await load().finally(() => markSaving(el, '')));
    const note = history?.load(saved);
    el.readOnly = false; // The bar shows the kept steps then.
    if (note) reset.note(note);
    syncControls();
    mounted.saved(saved);
    startWriting(el);
  } catch (error) {
    saveState.showEditorError(error.message);
  }
}
