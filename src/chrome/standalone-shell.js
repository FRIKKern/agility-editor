import { proofIssues } from '../core/proof-issues.js';
import { readerGap } from '../model/bound-display.js';
import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, draftPayload, draftTooLarge } from '../model/draft-size.js';
import { createFieldLedger } from './field-ledger.js';
import { mountLiveLink } from './live-link.js';
import { blockedLayoutLine, cleanHeadline, layoutLine, publishNote } from './proof-headline.js';
import { HISTORY_CLEARED, mountStandaloneHistory } from './standalone-history.js';
import { mountReset } from './standalone-reset.js';
import { createSaveState, requestStandalone } from './standalone-save-state.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {{ status: 'pass' | 'fail', rev: string | number, [key: string]: unknown }} ProofBundle */
/** @typedef {import('../ops/patch-block.js').PatchBlockOp} PatchBlockOp */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ id?: string, section: Section, rev: string, fields?: DocField[], start?: boolean }} Draft */
/** @typedef {'save' | 'reset' | 'restore'} SaveKind */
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
 */
export async function bootStandalone(el, panels = []) {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  const byId = (id) => doc.getElementById(id);
  mountLiveLink(doc);
  const proofSurfaces = byId('proof-surfaces');
  const stale = 'Draft changed since the last check. Run Check page again.';
  /** @type {Draft} */
  let saved;
  const ledger = createFieldLedger();
  const history = mountStandaloneHistory(el, ledger);
  const retry = byId('retry-save');
  const saveState = createSaveState(el, retry, byId('draft-error'));
  let saving = false;
  let busy = true;
  /** @type {{ id: string, cb: OnBusy }[]} */
  const busySubscribers = [];
  let runId = 0;
  const reset = mountReset(doc, {
    isBusy: () => !saved || saving,
    isStart: () => Boolean(saved?.start) && !saveState.hasError,
    current: () => el.section && { section: el.section, fields: el.fields },
    reset: () => save(null),
    restore: (kept) => save(kept.section, 'restore', kept.fields),
    focusEditor: () => el.focus(),
  });

  function syncControls() {
    const locked = !saved || saving;
    el.toggleAttribute('draft-unsaved', saveState.hasError);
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
    byId('reset').toggleAttribute('disabled', locked);
    reset.sync(locked);
    saveState.syncRetry(locked);
  }

  /** The next step after a publish request sits outside the status region: focus reads it, once. */
  function showNext(text = '') {
    const next = byId('proof-next');
    next.textContent = text;
    next.hidden = !text;
  }

  /** @param {...string} values */
  function showProof(...values) {
    proofSurfaces.hidden = true;
    showNext();
    byId('proof-empty').hidden = !values[4];
    // A Tab stop only with a result to read.
    const status = byId('proof-status');
    if (/^(Unchecked|Checking)$/.test(values[0])) status.removeAttribute('tabindex');
    else status.setAttribute('tabindex', '0');
    ['state', 'summary', 'parity', 'warnings', 'empty'].forEach((key, i) => {
      byId(`proof-${key}`).textContent = values[i] ?? '';
    });
  }

  function showBundle({ bundle, omitted = 0, videoOmitted = 0, headingWarnings = [] }) {
    const widths = new Set(bundle.diffs.map((diff) => diff.width)).size;
    const worst = bundle.diffs.reduce((max, diff) => diff.changed_px > max.changed_px ? diff : max,
      { changed_px: 0 });
    const maxPx = Number(worst.changed_px.toFixed(4));
    const parity = blockedLayoutLine(widths, maxPx, worst.width, worst.changed_px > 1);

    const videoNote = videoOmitted ? "Video isn't shown on the live page yet." : '';
    const emptyNote = omitted === saved.section.blocks.length
      ? 'Readers would see an empty page. Every block is left out.' : '';
    if (bundle.status === 'pass') {
      // "Parity" also names the Email and Terminal comparison, so a clean proof only reports a measured shift.
      showProof(cleanHeadline(saved.section.blocks, saved.fields, omitted), layoutLine(omitted - videoOmitted),
        maxPx ? `Largest shift ${maxPx}px (limit 1px).` : '', videoNote, emptyNote);
      proofSurfaces.hidden = false;
      return;
    }
    const { failed, count, warnings } = proofIssues(bundle.laws);
    const summary = count ? `Blocked: ${warnings} found. Fix ${count === 1 ? 'it' : 'them'} and check again.`
      : 'Blocked: the Web canvas and live page differ in layout.';
    const detail = failed.map(({ id, measured }) => `${id} (${measured})`).join(', ');
    const actionWarnings = saved.section.blocks.filter(({ type }) => type === 'action')
      .map((block) => readerGap(block, {}, saved.fields).alone);
    showProof('Blocked', summary, parity, [
      ...headingWarnings, ...actionWarnings, count ? `${warnings}: ${detail}` : '', videoNote,
    ].filter(Boolean).join('\n'), emptyNote);
  }

  /** @param {Draft} draft */
  function setDraft(draft, replace = true) {
    saved = draft;
    if (replace) ledger.clear();
    el.fields = draft.fields;
    if (replace) el.section = draft.section;
    el.rev = draft.rev;
  }

  /** A save PUTs `section`, a reset POSTs, and a restore PUTs the page a reset replaced, with its fields.
   * @param {Section | null} section @param {SaveKind} [kind] */
  async function save(section, kind = section ? 'save' : 'reset', fields = el.fields) {
    saving = true;
    syncControls();
    const isSave = kind === 'save';
    saveState.start(isSave);
    if (runId) {
      runId += 1;
      el.setProof(null);
      showProof('Unchecked', stale);
    }
    /** @type {Draft | undefined} */
    let draft;
    try {
      const payload = section ? draftPayload(section, fields, saved.rev) : undefined;
      if (section && draftTooLarge(payload)) {
        throw new Error(hasChangedEmbeddedImage(section, saved.section) ? DRAFT_IMAGE_TOO_LARGE : DRAFT_SIZE_HELP);
      }
      const next = section ? await requestStandalone('/api/draft', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }) : await requestStandalone('/api/reset', { method: 'POST' });
      const cleared = !isSave && history?.hasSteps();
      if (!isSave) history?.drop(saved);
      setDraft(next, !isSave);
      if (isSave) history?.save(next);
      draft = next;
      saveState.succeeded();
      if (cleared) saveState.showEditorError(HISTORY_CLEARED);
      if (isSave) reset.edited();
    } catch (error) {
      if (isSave && runId) showProof('Unchecked');
      saveState.failed(error, kind);
    } finally {
      saving = false;
      syncControls();
    }
    if (draft) notifySaved(draft);
    return draft;
  }

  el.frame = win.matchMedia('(min-width: 768px)').matches ? 'wide' : 'compact';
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
    el.setProof(null);
    showProof('Checking', 'Checking Web at 5 widths…');
    try {
      const result = await requestStandalone('/api/proof', { method: 'POST' });
      if (run !== runId) return;
      const { bundle } = result;
      if (String(bundle.rev) !== saved.rev || saved.rev !== el.rev) return showProof('Unchecked', stale);
      showBundle(result);
      el.setProof(bundle);
    } catch (error) {
      if (run === runId) showProof('Blocked', error.message);
    }
  }
  byId('check').addEventListener('action', (event) => {
    /** @type {CustomEvent} */ (event).detail.waitUntil(checkPage());
  });

  el.addEventListener('bp-agility:publish-request', (event) => {
    const rev = /** @type {CustomEvent} */ (event).detail?.rev;
    if (event.target !== el || el.readOnly || rev !== saved?.rev || rev !== el.rev || !el.isProofClean()) return;
    // The layout result stays; the status region does not change, so moving focus announces it once.
    showNext(publishNote());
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
    if (history?.load(saved)) saveState.showEditorError(HISTORY_CLEARED);
    syncControls();
    notifySaved(saved);
  } catch (error) {
    saveState.showEditorError(error.message);
  }
}

/** @param {Section} section @param {Section} previous */
function hasChangedEmbeddedImage(section, previous) {
  const oldSources = new Map(previous.blocks.map(({ id, src }) => [id, src]));
  return section.blocks.some(({ id, src }) =>
    typeof src === 'string' && /^data:/i.test(src) && src !== oldSources.get(id));
}
