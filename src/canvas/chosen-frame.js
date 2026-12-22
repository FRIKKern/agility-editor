// One calm frame round blocks chosen together, not one round each. It is a cell of the canvas's own grid, so it
// follows the blocks without being measured. Blocks with others between them get a frame for each part.

/** Whether two areas share a cell. @param {number[]} a @param {number[]} b */
const meet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** The smallest area round two. @param {number[]} a @param {number[]} b */
const round = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

/** @param {HTMLElement} canvas */
export function frameChosen(canvas) {
  for (const old of canvas.querySelectorAll('[data-slot="agility-chosen"]')) old.remove();
  const chosen = [], others = [];
  for (const node of canvas.querySelectorAll('[data-slot="agility-block"]')) {
    const area = (node.getAttribute('data-area') ?? '').split(',').map(Number);
    (node.getAttribute('aria-selected') === 'true' ? chosen : others).push(area);
  }
  canvas.toggleAttribute('data-together', chosen.length > 1);
  if (chosen.length < 2) return;
  chosen.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  /** @type {number[][]} */ const parts = [];
  for (const area of chosen) {
    const last = parts.length - 1, wider = last < 0 ? area : round(parts[last], area);
    if (last < 0 || others.some(other => meet(wider, other))) parts.push(area);
    else parts[last] = wider;
  }
  for (const [top, left, bottom, right] of parts) {
    const frame = canvas.ownerDocument.createElement('div');
    frame.dataset.slot = 'agility-chosen';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.gridRow = `${top} / ${bottom}`;
    frame.style.gridColumn = `${left} / ${right}`;
    canvas.append(frame);
  }
}
