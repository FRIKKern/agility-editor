// In Chrome with a mouse: while a carried text lands, or glides home, the words of the others are seen in every frame,
// wherever neither the sheet nor what was carried lies over them. Read from the picture Chrome draws, step by step.
import { ok } from 'node:assert/strict';
import { test } from 'node:test';
import { carry, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

/** The ink of each line of the others' words that nothing lies over, in the picture `url`. @param {string} url */
const INK = (url) => `(async () => {
  const picture = await createImageBitmap(await (await fetch(${JSON.stringify(url)})).blob());
  const paper = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true });
  paper.drawImage(picture, 0, 0);
  const own = ${node('b3')}, over = [...own.children].filter((el) => !el.matches('[data-resize], [data-grip]'))
    .map((el) => el.getBoundingClientRect()), out = {};
  for (const block of document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')) {
    if (block === own || !block.querySelector(':scope > p')) continue;
    const range = document.createRange();
    range.selectNodeContents(block.firstElementChild);
    [...range.getClientRects()].forEach((r, i) => {
      if (r.top < 130 || r.bottom > innerHeight - 70) return;
      if (over.some((o) => o.top < r.bottom + 4 && o.bottom > r.top - 4)) return;
      const box = [Math.floor(r.left), Math.round(r.top), Math.ceil(r.width), Math.round(r.height)];
      const { data } = paper.getImageData(...box);
      let ink = 0;
      for (let at = 0; at < data.length; at += 4) ink += Math.abs(data[at] - data[0]) / 255;
      out[block.dataset.blockId + ' line ' + i] = Math.round(ink);
    });
  }
  return out; })()`;

for (const [how, down] of /** @type {const} */ ([['a drop', 100], ['a drop up', -160], ['a glide home', 35],
  ['Escape', 100]])) {
  test(`${how}: no words of the others are gone while the block lands`, OPTIONS, async (t) => {
    const me = await openPage(t), { evaluate, spot, mouse, key, send, paint } = me, from = await spot('b3');
    const ink = async () => evaluate(INK(`data:image/png;base64,${(await send('Page.captureScreenshot',
      { format: 'png' })).data}`));
    const to = { x: from.x + 20, y: from.y + down };
    await carry(me, from, to, 8);
    // Each stands still from the moment it begins, however slow the machine is.
    await evaluate(`(() => { window.fly = []; const { animate } = Element.prototype;
      Element.prototype.animate = function (...how) { const one = animate.apply(this, how); one.pause(); fly.push(one);
        return one; }; return true; })()`);
    if (how === 'Escape') await key('Escape'); else await mouse('mouseReleased', to);
    await until(() => evaluate('fly.length'), (/** @type {number} */ n) => n > 1);
    await paint();
    /** @type {[number, Record<string, number>][]} */ const steps = [];
    for (let ms = 0; ms <= 200; ms += 12.5) {
      await evaluate(`fly.forEach((a) => { a.currentTime = ${ms}; }); true`);
      steps.push([ms, await ink()]);
    }
    await evaluate('fly.forEach((a) => a.finish()); true');
    if (how === 'Escape') await mouse('mouseReleased', to);
    await paint();
    const still = await ink();
    let read = 0;
    for (const [ms, lines] of steps) for (const [line, seen] of Object.entries(lines)) {
      if (!still[line]) continue;
      read++;
      ok(seen > 0.7 * still[line], `${line} at ${ms} ms: ${seen} of ${still[line]}`);
    }
    t.diagnostic(`${read} lines read in ${steps.length} pictures`);
    ok(read > 40, `${read} lines were read`);
  });
}
