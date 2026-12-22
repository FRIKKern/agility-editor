// One calm frame round blocks chosen together, when everything inside it is chosen. With another block in there, the
// frame would say that it is chosen too, so then each block keeps its own line. The frame is a cell of the canvas's
// own grid, so it follows the blocks without being measured.

/** @type {WeakSet<HTMLElement>} */
const watched = new WeakSet();
/** The line round a chosen block is thicker while the keyboard is in use, to show where it is. Chrome says so after a
 * press with the mouse too, so the canvas keeps its own mark of that. The faint line under the pointer goes at a key,
 * until the pointer moves: a key can bring another block under it. @param {HTMLElement} canvas */
function markPointer(canvas) {
  if (watched.has(canvas)) return;
  watched.add(canvas);
  const mark = (/** @type {boolean} */ on) => { canvas.toggleAttribute('data-pointed', on); };
  canvas.addEventListener('pointerdown', () => mark(true), true);
  // Tab can come from anywhere on the page.
  canvas.ownerDocument.addEventListener?.('keydown', () => {
    mark(false);
    canvas.toggleAttribute('data-keys', true);
  }, true);
  // The browser sends a move also when the page scrolls under a pointer that stands still.
  let last = '';
  canvas.addEventListener('pointermove', ({ clientX, clientY }) => {
    const at = `${clientX} ${clientY}`;
    if (at !== last) canvas.toggleAttribute('data-keys', false);
    last = at;
  });
}

/** @param {HTMLElement} canvas */
export function frameChosen(canvas) {
  markPointer(canvas);
  canvas.querySelector('[data-slot="agility-chosen"]')?.remove();
  /** @type {number[][]} */ const chosen = [];
  /** @type {number[][]} */ const others = [];
  for (const node of canvas.querySelectorAll('[data-slot="agility-block"]')) {
    const area = (node.getAttribute('data-area') ?? '').split(',').map(Number);
    (node.getAttribute('aria-selected') === 'true' ? chosen : others).push(area);
  }
  const side = (/** @type {number} */ i) => Math[i < 2 ? 'min' : 'max'](...chosen.map((area) => area[i]));
  const [top, left, bottom, right] = [0, 1, 2, 3].map(side), many = chosen.length > 1;
  const alone = many && !others.some((a) => a[0] < bottom && top < a[2] && a[1] < right && left < a[3]);
  canvas.toggleAttribute('data-many', many);
  canvas.toggleAttribute('data-together', alone);
  if (!alone) return;
  const frame = canvas.ownerDocument.createElement('div');
  frame.dataset.slot = 'agility-chosen';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'z-index:1;pointer-events:none;border:1px solid var(--ui-ring-border)';
  frame.style.gridRow = `${top} / ${bottom}`;
  frame.style.gridColumn = `${left} / ${right}`;
  canvas.append(frame);
}
