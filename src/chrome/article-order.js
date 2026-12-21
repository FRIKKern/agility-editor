// Part of the bar's normal flow, below both the embed picker and the standalone width controls.
// Keep the same button while saving so a focus change never hides the explanation.
import { createChromeButton } from './button.js';

/** @typedef {{ follow: () => void, disabled: boolean }} OrderNotice */
/** @param {Document} doc @param {HTMLElement} bar */
export function articleOrderNotice(doc, bar) {
  /** @type {OrderNotice | undefined} */ let state;
  /** @type {ReturnType<typeof createLine>} */ let notice;
  function createLine() {
    const line = doc.createElement('div');
    line.dataset.slot = 'agility-compact-order';
    line.style.cssText = 'order:1;flex:1 0 100%;min-width:0;display:flex;flex-wrap:wrap;align-items:center;'
      + 'gap:var(--agility-gap-s);font-size:0.875rem;overflow-wrap:anywhere';
    const words = doc.createElement('span');
    words.textContent = 'Compact shows blocks in a different order.';
    const follow = createChromeButton(doc, 'Follow article order', () => state?.follow(), true);
    line.append(words, follow.host);
    return { line, follow };
  }
  return (/** @type {OrderNotice | undefined} */ next) => {
    state = next;
    if (!next) {
      notice?.line.remove();
      return;
    }
    const { line, follow } = notice ??= createLine();
    if (!line.parentNode) bar.append(line);
    follow.setDisabled(next.disabled);
  };
}
