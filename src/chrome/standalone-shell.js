import { blockLabel } from '../canvas/grid.js';
import { actionTextKey, isActionHref } from '../ops/patch-block.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../ops/patch-block.js').PatchBlockOp} PatchBlockOp */
/** @typedef {{ section: Section, rev: string }} Draft */
/** @typedef {(draft: Draft) => void} OnSaved */
/** @typedef {(busy: boolean) => void} OnBusy */
/**
 * @typedef {HTMLElement & {
 *   readOnly: boolean, rev: string, frame: string, section: Section | null, selected: string[],
 *   apply: (op: PatchBlockOp) => boolean, focusBlock: (id: string) => boolean
 * }} ShellEditor
 */
/**
 * @template {ShellEditor} Editor
 * @typedef {{ doc: Document, editor: Editor, details: Element, nav: Element, getDraft: () => Draft | undefined,
 *   isBusy: () => boolean, onBusy: (cb: OnBusy) => () => void }} PanelContext
 */
/**
 * Mounts optional panels in order before fetching the draft. A mount can return a listener for
 * the initial draft, successful saves and resets, and drafts reloaded after a failed save.
 * Busy is the shell's lock: true until the first draft loads (and for good if it fails) and while a
 * save or reset runs; panels disable their controls while it holds. `isBusy()` reads it,
 * `onBusy(cb)` calls cb(busy) on each change (not at once) and returns an unsubscribe.
 * @template {ShellEditor} Editor
 * @param {Editor} el
 * @param {ReadonlyArray<{ id: string, mount: (ctx: PanelContext<Editor>) => OnSaved | void }>} [panels]
 */
export async function bootStandalone(el, panels = []) {
  const doc = el.ownerDocument;
  const byId = (id) => doc.getElementById(id);
  const form = byId('content');
  const fields = Array.from(form.querySelectorAll('ui-field'), (element) => {
    const host = /** @type {HTMLElement} */ (element);
    const control = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (host.querySelector('input, textarea'));
    return { host, key: host.dataset.key, control, baseline: '' };
  });
  /** @type {Record<string, string[]>} */
  const fieldKeys = {
    heading: ['heading', 'level'],
    paragraph: ['text'],
    figure: ['alt', 'caption'],
    image: ['alt', 'caption'],
    action: ['label', 'href'],
  };
  const stale = 'Draft changed since the last check. Run Check page again.';
  /** @type {Draft} */
  let saved;
  let saving = false;
  let busy = true;
  /** @type {{ id: string, cb: OnBusy }[]} */
  const busySubscribers = [];
  let runId = 0;

  const selected = () => el.selected.length === 1
    && el.section?.blocks.find(({ id }) => id === el.selected[0]);
  const keyFor = (block, key) => key === 'label' ? actionTextKey(block) : key;
  const valueOf = (block, key) => key === 'label' ? blockLabel(block) : block[key] ?? (key === 'level' ? 2 : '');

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
    for (const id of ['check', 'reset', 'apply']) {
      byId(id).toggleAttribute('disabled', locked || (id === 'apply' && form.hidden));
    }
    for (const { host } of fields) host.toggleAttribute('disabled', locked);
  }

  function fieldError({ host, control }, message) {
    control.setCustomValidity(message);
    host.toggleAttribute('invalid', Boolean(message));
    host.querySelector('ui-field-error')?.replaceChildren(message);
  }

  function syncInspector() {
    const block = selected();
    const keys = block && Object.hasOwn(fieldKeys, block.type) ? fieldKeys[block.type] : [];
    form.hidden = !keys.length;
    byId('empty-selection').hidden = !form.hidden;
    byId('form-error').textContent = '';
    for (const field of fields) {
      const { key, host, control } = field;
      host.hidden = !keys.includes(key);
      control.value = host.hidden ? '' : valueOf(block, keyFor(block, key));
      field.baseline = control.value;
      fieldError(field, '');
    }
    syncControls();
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
    const response = await fetch(path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  }

  /** @param {Draft} draft */
  function setDraft(draft, replace = true) {
    saved = draft;
    if (replace) el.section = draft.section;
    el.rev = draft.rev;
    syncInspector();
  }

  /** @param {Section | null} section */
  async function save(section) {
    saving = true;
    syncControls();
    byId('draft-error').textContent = '';
    if (runId) {
      runId += 1;
      showProof('Unchecked', stale);
    }
    /** @type {Draft | undefined} */
    let draft;
    try {
      draft = section ? await api('/api/draft', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ section, rev: saved.rev }),
      }) : await api('/api/reset', { method: 'POST' });
      setDraft(draft, !section);
    } catch (error) {
      if (section) {
        // The editor goes back to the last good draft, and the panels must follow it, even when the reload fails.
        draft = (await api('/api/draft').catch(() => undefined)) ?? saved;
        setDraft(draft);
      }
      byId('draft-error').textContent = error.message;
    } finally {
      saving = false;
      syncControls();
    }
    if (draft) notifySaved(draft);
  }

  el.frame = doc.defaultView.matchMedia('(min-width: 768px)').matches ? 'wide' : 'compact';
  el.addEventListener('bp-agility:select', syncInspector);
  el.addEventListener('bp-agility:ops', () => { void save(el.section); });
  el.addEventListener('bp-agility:error', (event) => {
    byId('draft-error').textContent = /** @type {CustomEvent} */ (event).detail.message;
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const block = saved && !saving && selected();
    if (!block) return;
    /** @type {Record<string, unknown>} */
    const set = {};
    let errors = 0, invalid;
    for (const field of fields.filter(({ host }) => !host.hidden)) {
      const { control, host } = field;
      if (control.value === field.baseline) { fieldError(field, ''); continue; }
      const key = keyFor(block, field.key);
      const value = key === 'href' ? control.value : control.value.trim();
      let error = !value && control.required ? `${host.querySelector('ui-field-label').textContent} cannot be empty.`
        : '';
      if (key === 'level' && !/^[1-6]$/.test(value)) error = 'Level must be 1 to 6.';
      if (key === 'href' && value && !isActionHref(value))
        error = /\s/.test(value) ? 'Link URL cannot contain spaces.' : 'Enter a valid link URL.';
      fieldError(field, error);
      if (error) { errors += 1; invalid ??= control; }
      else if (value !== field.baseline) set[key] = key === 'level' ? Number(value) : value;
    }
    byId('form-error').textContent = errors ? `Fix the marked field${errors > 1 ? 's' : ''} before applying.` : '';
    if (invalid) invalid.focus();
    else if (Object.keys(set).length && el.apply({ op: 'patch-block', id: block.id, set })) el.focusBlock(block.id);
  });

  byId('reset').addEventListener('click', () => {
    if (saved && !saving) void save(null);
  });
  async function checkPage() {
    if (!saved || saving) return;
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
    getDraft: () => saved, isBusy: () => busy,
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
    notifySaved(saved);
  } catch (error) {
    byId('draft-error').textContent = error.message;
  }
}
