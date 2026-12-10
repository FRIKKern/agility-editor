import { imageProofIssues, proofIssues, proofLawDetails } from '../core/proof-issues.js';
import { typeName } from '../model/block-type-name.js';
import { readerGap } from '../model/bound-display.js';
import { blockedLayoutLine, cleanHeadline, layoutLine } from './proof-headline.js';
import { createShowButton } from './show-label.js';

/** @typedef {(id: string, onBack: () => void) => void} ShowImage */

/**
 * @param {HTMLElement | null} list
 * @param {ReturnType<typeof import('../core/proof-issues.js').imageProofIssues>} issues
 * @param {ShowImage} show
 */
function appendProofImageRows(list, issues, show) {
  if (!list || !issues.length) return;
  const doc = list.ownerDocument;
  list.append(...issues.map(({ block, label, message }) => {
    const row = doc.createElement('li');
    const button = createShowButton(doc, label || typeName(block.type), () => {
      show(block.id, () => (button.slot.isConnected ? button.slot : doc.getElementById('proof-status'))?.focus());
    });
    button.setDisabled(false);
    row.append(message, ' ', button.host);
    return row;
  }));
}

/** @param {Document} doc @param {ShowImage} showImage */
export function mountStandaloneProof(doc, showImage) {
  const byId = (id) => doc.getElementById(id);
  const proofSurfaces = byId('proof-surfaces');
  const proofImages = byId('proof-images');

  /** The next step after a publish request sits outside the status region: focus reads it, once. */
  function showNext(text = '') {
    const next = byId('proof-next');
    next.textContent = text;
    next.hidden = !text;
  }

  /** @param {...string} values */
  function showProof(...values) {
    proofSurfaces.hidden = true;
    if (proofImages) proofImages.textContent = '';
    showNext();
    byId('proof-empty').hidden = !values[4];
    // The status is a Tab stop only while it has a result to read; it is announced as a status either way.
    const status = byId('proof-status');
    if (/^(Unchecked|Checking)$/.test(values[0])) status.removeAttribute('tabindex');
    else status.setAttribute('tabindex', '0');
    ['state', 'summary', 'parity', 'warnings', 'empty'].forEach((key, i) => {
      byId(`proof-${key}`).textContent = values[i] ?? '';
    });
  }

  /** @param {import('./standalone-shell.js').Draft} saved */
  function showBundle(saved, { bundle, omitted = 0, videoOmitted = 0, headingWarnings = [], missingAltIds = [] }) {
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
    const images = imageProofIssues(saved.section.blocks, missingAltIds, saved.fields);
    const detail = proofLawDetails(failed, proofImages ? images.length : 0);
    const actionWarnings = saved.section.blocks.filter(({ type }) => type === 'action')
      .map((block) => readerGap(block, {}, saved.fields).alone);
    showProof('Blocked', summary, parity, [
      ...headingWarnings, ...actionWarnings, count && detail ? `${warnings}: ${detail}` : '', videoNote,
    ].filter(Boolean).join('\n'), emptyNote);
    appendProofImageRows(proofImages, images, showImage);
  }

  return { showNext, showProof, showBundle };
}
