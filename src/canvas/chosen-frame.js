// One calm frame round blocks chosen together, when everything inside it is chosen. With another block in there, the
// frame would say that it is chosen too, so then each block keeps its own line. The frame is a cell of the canvas's
// own grid, so it follows the blocks without being measured.

/** @type {WeakSet<HTMLElement>} */
const watched = new WeakSet();
/** The line round a chosen block is thicker while the keyboard is in use, to show where it is. Chrome says so after a
 * press with the mouse too, so the canvas keeps its own mark of that. @param {HTMLElement} canvas */
function markPointer(canvas) {
  if (watched.has(canvas)) return;
  watched.add(canvas);
  let pressing = false;
  const mark = (/** @type {boolean} */ on) => { canvas.toggleAttribute('data-pointed', on); };
  canvas.addEventListener('pointerdown', () => {
    mark(pressing = true);
    setTimeout(() => { pressing = false; });
  }, true);
  canvas.addEventListener('keydown', () => mark(false), true);
  canvas.addEventListener('focusin', (ev) => {
    if (!pressing && !canvas.contains(/** @type {Node | null} */ (ev.relatedTarget))) mark(false);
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
  frame.style.gridRow = `${top} / ${bottom}`;
  frame.style.gridColumn = `${left} / ${right}`;
  canvas.append(frame);
}
