import { DRAFT_IMAGE_TOO_LARGE, DRAFT_SIZE_HELP, draftPayload, draftTooLarge } from '../model/draft-size.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/patch-block.js').PatchBlockOp} PatchBlockOp */
/** @typedef {import('../model/doc-fields.js').DocField} DocField */
/** @typedef {{ section: Section, rev: string, fields?: DocField[] }} Draft */
/** @typedef {(draft: Draft) => void} OnSaved */
/** @typedef {(busy: boolean) => void} OnBusy */
/**
 * @typedef {HTMLElement & {
 *   readOnly: boolean, rev: string, frame: string, section: Section | null, selected: string[],
 *   fields?: import('../model/bound-display.js').FieldTitles,
 *   apply: (op: PatchBlockOp) => boolean, focusBlock: (id: string) => boolean
 * }} ShellEditor
 */
/**
 * @template {ShellEditor} Editor
 * @typedef {{ doc: Document, editor: Editor, details: Element, nav: Element, getDraft: () => Draft | undefined,
 *   isBusy: () => boolean, onBusy: (cb: OnBusy) => () => void, setFields: (fields: DocField[]) => void }} PanelContext
 */
class DraftConflict extends Error {}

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
  const stale = 'Draft changed since the last check. Run Check page again.';
  /** @type {Draft} */
  let saved;
  const retry = byId('retry-save');
  const draftError = byId('draft-error');
  let saving = false;
  let saveError = '';
  let conflicted = false;
  let busy = true;
  /** @type {{ id: string, cb: OnBusy }[]} */
  const busySubscribers = [];
  let runId = 0;

  function syncControls() {
    const locked = !saved || saving;
    el.readOnly = locked;
    if (locked !== busy) {
      busy = locked;
      for (const { id, cb } of [...busySubscribers]) {
        try { cb(busy); }
        catch (error) { console.error(`Panel "${id}" failed to follow busy.`, error); }
      }
    }
    byId('check').toggleAttribute('disabled', locked || Boolean(saveError));
    byId('reset').toggleAttribute('disabled', locked);
    const hideRetry = !saveError || conflicted;
    const focused = doc.activeElement;
    if (hideRetry && focused && retry.contains(focused) && !el.focusBlock(el.selected[0])) el.focus();
    retry.hidden = hideRetry;
    retry.toggleAttribute('disabled', locked);
  }

  /** @param {BeforeUnloadEvent} event */
  function warnUnsaved(event) {
    event.preventDefault();
    event.returnValue = true;
  }

  /** @param {...string} values */
  function showProof(...values) {
    ['state', 'summary', 'parity', 'warnings'].forEach((key, i) => {
      byId(`proof-${key}`).textContent = values[i] ?? '';
    });
  }

  function showBundle(bundle) {
    const widths = new Set(bundle.diffs.map((diff) => diff.width)).size;
    const worst = bundle.diffs.reduce((max, diff) => diff.changed_px > max.changed_px ? diff : max,
      { changed_px: 0 });
    const maxPx = Number(worst.changed_px.toFixed(4));
    let parity = `1px parity holds across all 5 widths${maxPx ? ` (max drift ${maxPx}px)` : ''}.`;
    if (widths < 5) parity = `1px parity incomplete: measured ${widths} of 5 widths.`;
    else if (worst.changed_px > 1) parity = `1px parity failed: ${maxPx}px drift at ${worst.width}px (limit 1px).`;

    if (bundle.status === 'pass') return showProof('Clean', 'Clean at 5 widths', parity);
    const warnings = bundle.laws.filter((law) => law.status === 'fail');
    const count = warnings.reduce((sum, law) => sum + law.measured, 0);
    const total = `${count} ${count === 1 ? 'warning' : 'warnings'}`;
    const summary = count ? `Blocked: ${total} found. Fix ${count === 1 ? 'it' : 'them'} and check again.`
      : 'Blocked: canvas and live page drifted past 1px.';
    const detail = warnings.map(({ id, measured }) => `${id} (${measured})`).join(', ');
    showProof('Blocked', summary, parity, count ? `${total}: ${detail}` : '');
  }

  /** @param {string} path @param {RequestInit} [options] */
  async function api(path, options) {
    let response;
    try { response = await fetch(path, options); }
    catch (error) {
      if (error instanceof TypeError) throw new Error('Could not reach the save service. Try again.', { cause: error });
      throw error;
    }
    if (response.status === 413) throw new Error(DRAFT_SIZE_HELP);
    if (response.status === 409) {
      throw new DraftConflict('This draft changed elsewhere. Copy your edits before reloading to get the newer draft.');
    }
    if (response.ok) return response.json();
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'The save service refused the request.');
  }

  /** @param {Draft} draft */
  function setDraft(draft, replace = true) {
    saved = draft;
    el.fields = draft.fields;
    if (replace) el.section = draft.section;
    el.rev = draft.rev;
  }

  /** @param {Section | null} section */
  async function save(section) {
    saving = true;
    syncControls();
    draftError.textContent = '';
    if (runId) {
      runId += 1;
      showProof('Unchecked', stale);
    }
    /** @type {Draft | undefined} */
    let draft;
    try {
      const payload = section ? draftPayload(section, el.fields, saved.rev) : undefined;
      if (section && draftTooLarge(payload)) {
        throw new Error(hasChangedEmbeddedImage(section, saved.section) ? DRAFT_IMAGE_TOO_LARGE : DRAFT_SIZE_HELP);
      }
      const next = section ? await api('/api/draft', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }) : await api('/api/reset', { method: 'POST' });
      setDraft(next, !section);
      draft = next;
      saveError = '';
      conflicted = false;
      win.removeEventListener('beforeunload', warnUnsaved);
    } catch (error) {
      if (section) {
        conflicted = error instanceof DraftConflict;
        saveError = `Draft not saved. Your edits are still here. ${error.message}`;
        win.addEventListener('beforeunload', warnUnsaved);
        if (runId) showProof('Unchecked');
      }
      draftError.textContent = section ? saveError : `Could not reset the draft. ${error.message} ${saveError}`.trim();
    } finally {
      saving = false;
      syncControls();
    }
    if (draft) notifySaved(draft);
  }

  el.frame = win.matchMedia('(min-width: 768px)').matches ? 'wide' : 'compact';
  el.addEventListener('bp-agility:ops', () => {
    if (!saved || saving || conflicted) return;
    const section = el.section;
    if (section) void save(section);
  });
  el.addEventListener('bp-agility:error', (event) => {
    const message = /** @type {CustomEvent} */ (event).detail.message;
    draftError.textContent = saveError ? `${saveError} ${message}` : message;
  });
  retry.addEventListener('action', () => {
    if (!saveError || !saved || saving || conflicted) return;
    const section = el.section;
    if (section) void save(section);
  });
  byId('reset').addEventListener('click', () => {
    if (saved && !saving) void save(null);
  });
  async function checkPage() {
    if (!saved || saving || saveError) return;
    const run = ++runId;
    showProof('Checking', 'Checking the page at 5 widths…');
    try {
      const { bundle } = await api('/api/proof', { method: 'POST' });
      if (run !== runId) return;
      if (String(bundle.rev) === saved.rev) showBundle(bundle);
      else showProof('Unchecked', stale);
    } catch (error) {
      if (run === runId) showProof('Blocked', error.message);
    }
  }
  byId('check').addEventListener('action', (event) => {
    /** @type {CustomEvent} */ (event).detail.waitUntil(checkPage());
  });

  const base = {
    doc, editor: el, details: doc.querySelector('.details'), nav: doc.querySelector('.top nav'),
    getDraft: () => saved, isBusy: () => busy, setFields: (list) => { el.fields = list; },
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
    setDraft(await api('/api/draft'));
    syncControls();
    notifySaved(saved);
  } catch (error) {
    draftError.textContent = error.message;
  }
}

/** @param {Section} section @param {Section} previous */
function hasChangedEmbeddedImage(section, previous) {
  const oldSources = new Map(previous.blocks.map(({ id, src }) => [id, src]));
  return section.blocks.some(({ id, src }) =>
    typeof src === 'string' && /^data:/i.test(src) && src !== oldSources.get(id));
}
