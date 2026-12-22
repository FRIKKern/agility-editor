// "Check page" on Agility's own page: runs the checks against the saved page, says how it went, and drops a result
// that an edit has overtaken.
import { checkRunning } from './bar.js';
import { UNCHECKED } from './standalone-proof.js';
import { notChecked, requestStandalone } from './standalone-save-state.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */

const STALE = 'Draft changed since the last check. Run Check page again.';

/** @param {{ el: import('./standalone-shell.js').ShellEditor,
 *   proof: Pick<ReturnType<typeof import('./standalone-proof.js').mountStandaloneProof>,
 *     'showProof' | 'showBundle' | 'showFocused'>,
 *   checkImages: () => Promise<unknown>, saved: () => Draft | undefined, ready: () => boolean }} page
 *   `ready`: the page is saved and nothing is on its way */
export function mountPageCheck({ el, proof, checkImages, saved, ready }) {
  const doc = el.ownerDocument, { showProof, showBundle, showFocused } = proof;
  const button = /** @type {HTMLElement} */ (doc.getElementById('check'));
  const publish = () => /** @type {HTMLElement | null} */ (doc.querySelector('[data-slot=agility-publish]'));
  /** Counts the checks, and every edit after the first of them. */ let runId = 0;

  async function check() {
    if (!ready()) return;
    const run = ++runId, bar = publish();
    checkRunning(bar, true);
    let failed = false;
    el.setProof(null);
    showProof('Checking', 'Checking Web at 5 widths…');
    const show = (/** @type {() => void} */ write) => {
      const active = doc.activeElement;
      if (!active || active === doc.body || button.contains(active)) showFocused(write);
      else write();
    };
    try {
      const images = checkImages().catch(() => {});
      const result = await requestStandalone('/api/proof', { method: 'POST' });
      await images;
      if (run !== runId) return;
      const { bundle } = result, page = saved();
      if (String(bundle.rev) !== page.rev || page.rev !== el.rev) return showProof(UNCHECKED, STALE);
      show(() => showBundle(page, result));
      el.setProof(bundle);
    } catch (error) {
      failed = true;
      if (run === runId) show(() => showProof('Couldn’t check', notChecked(error)));
    } finally {
      if (run === runId) checkRunning(bar, false, failed);
    }
  }
  button.addEventListener('action', (event) => {
    /** @type {CustomEvent} */ (event).detail.waitUntil(check());
  });
  return {
    /** The page has changed: what a check found no longer holds. */
    invalidate() {
      if (!runId) return;
      runId += 1;
      checkRunning(publish(), false);
      el.setProof(null);
      showProof(UNCHECKED, STALE);
    },
    /** The change wasn't stored, so there is nothing to say of it. */
    unsaid() { if (runId) showProof(UNCHECKED); },
  };
}
