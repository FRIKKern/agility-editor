// An edge or a corner of a block in the hand, and what stands after the page, for Chrome
// (scripts/dev-held-size.test.mjs and scripts/dev-size-at-foot.test.mjs).
import { editor, node } from './held-page.mjs';

/** Chooses a block and takes one of its handles. @param {any} me @param {string} id @param {string} dir
 * @param {number} [above] with the page scrolled to so many px above its foot */
export async function take({ evaluate, mouse, paint }, id, dir, above) {
  await evaluate(`${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' });
    ${editor}.select(['${id}']); true`);
  await paint();
  if (above !== undefined) {
    await evaluate(`scrollTo({ top: document.documentElement.scrollHeight - innerHeight - ${above},
      behavior: 'instant' }); true`);
    await paint();
  }
  const from = await evaluate(`(() => { const r = ${node(id)}.querySelector('[data-resize=${dir}]')
    .getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await mouse('mouseMoved', from);
  // Writes down, for each frame, where the block's sides are from the pointer, and where all the others stand.
  await evaluate(`(() => { window.frames = []; let last = 0, at = { x: ${from.x}, y: ${from.y} }, on = true;
    const others = () => [...document.querySelectorAll('[data-slot=agility-canvas] > [data-block-id]')]
      .filter((el) => el !== ${node(id)}).flatMap((el) => { const r = el.getBoundingClientRect();
        return [r.left, r.top + scrollY, r.width, r.height]; });
    const stood = others(), page = scrollY;
    const moved = () => { const now = others(); return Math.max(...now.map((n, i) => Math.abs(n - stood[i]))); };
    addEventListener('pointermove', (ev) => { at = { x: ev.clientX, y: ev.clientY }; }, true);
    const look = (now) => { if (!on) return; const block = ${node(id)}, r = block?.getBoundingClientRect();
      const img = block?.querySelector('img')?.getBoundingClientRect();
      frames.push({ took: last ? now - last : 0, right: r.right - at.x, bottom: r.bottom - at.y,
        moved: moved(), scrolled: scrollY - page, shape: img ? img.width / img.height : 0,
        wide: img?.width ?? r.width });
      last = now;
      requestAnimationFrame(look); };
    window.glides = [];
    const { animate } = Element.prototype;
    Element.prototype.animate = function (keys, how) { if (keys[0].transform) glides.push(how.duration);
      return animate.call(this, keys, how); };
    requestAnimationFrame(look); window.stop = () => { on = false; return frames; }; return true; })()`);
  return from;
}
export const state = `[JSON.stringify(${editor}.section.layout.frames), ${editor}.rev].join()`;

/** What stands after the page, such as the proof, and has words of the page over it, and how far down they reach. The
 * panel is left out: it stands over the page, and hides what goes under it. */
export const OVER = `(() => { const page = document.querySelector('bp-agility'), out = [];
  const words = [...page.querySelectorAll('[data-slot=agility-canvas] p')].map((el) => el.getBoundingClientRect());
  for (const el of document.querySelectorAll('main *')) {
    if (!(page.compareDocumentPosition(el) & 4) || page.contains(el) || el.closest('.inspector')) continue;
    if (![...el.childNodes].some((at) => at.nodeType === 3 && at.data.trim()) || !el.checkVisibility()) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.top >= innerHeight) continue;
    for (const o of words) {
      if (o.bottom <= r.top + 1 || o.top >= r.bottom - 1 || o.right <= r.left || o.left >= r.right) continue;
      out.push(el.textContent.trim().slice(0, 30) + ' ' + Math.round(o.bottom - r.top)); } }
  return out; })()`;

/** All that stands after the page and takes room there. */
export const BELOW = `[...document.querySelectorAll('main > *, main .inspector')].filter((el) => el.checkVisibility()
  && document.querySelector('bp-agility').compareDocumentPosition(el) === 4
  && getComputedStyle(el).position !== 'fixed' && el.getBoundingClientRect().height)`;

/** Short words, so that much of what stands after the page is in sight. On a phone those above the picture are longer:
 * else the page is lower than the least it may be, and nothing after it moves. @param {number} width */
export const coats = (width) => Array.from({ length: 8 }, (_, i) =>
  'Bring a warm coat. '.repeat(width === 390 && i < 5 ? 12 : 1).trim());
