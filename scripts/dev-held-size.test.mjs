// In Chrome with a mouse: while an edge or a corner of a block is pulled, the block itself has the size of the hand, in
// every frame. A picture keeps its shape, nothing else on the page moves, and nothing is stored before it is let go.
// Then what stands below slides once, and never over what stands after the page. Escape gives the old size back. More
// than 20 px behind the hand is a fault.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { editor, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

/** Chooses a block and takes one of its handles. @param {any} me @param {string} id @param {string} dir */
async function take({ evaluate, mouse, paint }, id, dir) {
  await evaluate(`${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' });
    ${editor}.select(['${id}']); true`);
  await paint();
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
const state = `[JSON.stringify(${editor}.section.layout.frames), ${editor}.rev].join()`;
const left = (/** @type {string} */ id) => `(() => { const { style } = ${node(id)};
  return [document.querySelector('[data-slot=agility-canvas]').style.gridTemplateRows, style.width, style.position,
    document.querySelectorAll('[data-slot=agility-ghost]').length]; })()`;

for (const [width, id, dir, dx, dy] of /** @type {const} */ ([[1440, 'b5', 'se', -300, -170],
  [1440, 'b4', 'e', -300, 0], [1440, 'b4', 's', 0, 90], [1440, 'b13', 's', 0, 90],
  [390, 'b5', 'se', -120, -40], [390, 'b4', 'e', -120, 0]])) {
  const named = id === 'b5' ? 'a picture' : id === 'b13' ? 'the last text' : 'a text';
  test(`at ${width} px ${named} pulled by ${dir} is under the hand in every frame`,
    OPTIONS, async (t) => {
      const me = await openPage(t, 14, width), { evaluate, mouse, paint } = me, from = await take(me, id, dir);
      const was = await evaluate(state), scroll = await evaluate('scrollY');
      await mouse('mousePressed', from, 1);
      for (let i = 1; i <= 40; i++) {
        await mouse('mouseMoved', { x: from.x + dx * i / 40, y: from.y + dy * i / 40 }, 1);
        await paint();
      }
      equal(await evaluate(state), was, 'nothing is stored yet');
      const frames = await evaluate('stop()'), [first] = frames;
      const far = Math.max(...frames.map((/** @type {any} */ f) => Math.max(
        dir.includes('e') ? Math.abs(f.right - first.right) : 0, dir === 's' ? Math.abs(f.bottom - first.bottom) : 0)));
      t.diagnostic(`${frames.length} frames, at most ${far.toFixed(1)} px behind`);
      ok(frames.length > 40 && far < 20, `${far} px behind the hand`);
      const [moved, scrolled] = ['moved', 'scrolled'].map((what) =>
        Math.max(...frames.map((/** @type {any} */ f) => Math.abs(f[what]))));
      t.diagnostic(`the others moved ${moved.toFixed(2)} px, and the page scrolled ${scrolled.toFixed(2)}`);
      ok(moved < 1 && scrolled < 1, `nothing else moves: ${moved}, ${scrolled}`);
      if (id === 'b5') {
        ok(frames.every((/** @type {any} */ f) => Math.abs(f.shape - first.shape) < 0.02), 'it keeps its shape');
        ok(frames.at(-1).wide < first.wide - 100, `the picture itself is ${frames.at(-1).wide} px wide`);
      }
      await mouse('mouseReleased', { x: from.x + dx, y: from.y + dy });
      // The lower edge of a text stops where the next block begins, so nothing is stored. The last one has room.
      const stops = id === 'b4' && dir === 's';
      if (!stops) await until(() => evaluate(state), (/** @type {string} */ now) => now !== was);
      await paint();
      if (id === 'b5') {
        const glide = await evaluate('glides');
        ok(glide.includes(200), `what stands below slides: ${glide}`);
      }
      await evaluate('new Promise((done) => setTimeout(() => done(true), 500))');
      if (stops) equal(await evaluate(state), was, 'nothing is stored: the next block begins there');
      deepEqual(await evaluate(left(id)), ['', '', '', 0], 'nothing is left');
      equal(await evaluate('scrollY'), scroll, 'the page stays');
    });
}

/** What stands after the page, such as the proof, and has words of the page over it, and how far down they reach. The
 * panel is left out: it stands over the page, and hides what goes under it. */
const OVER = `(() => { const page = document.querySelector('bp-agility'), out = [];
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

for (const [width, dx, dy] of [[1440, -330, -180], [390, -160, -60]]) {
  test(`at ${width} px a picture is let go smaller: no words slide over what stands after the page`, OPTIONS,
    async (t) => {
      const me = await openPage(t, 8, width, 'light', Array(8).fill('Bring a warm coat.'));
      const { evaluate, mouse, paint } = me, from = await take(me, 'b5', 'se'), was = await evaluate(state);
      const canvas = `document.querySelector('[data-slot=agility-canvas]')`;
      const end = `${canvas}.getBoundingClientRect().height`, high = await evaluate(end);
      await mouse('mousePressed', from, 1);
      for (let i = 1; i <= 8; i++) {
        await mouse('mouseMoved', { x: from.x + dx * i / 8, y: from.y + dy * i / 8 }, 1);
        await paint();
      }
      // Each stands still from the moment it begins, however slow the machine is.
      await evaluate(`(() => { window.fly = []; const { animate } = Element.prototype;
        Element.prototype.animate = function (...how) { const one = animate.apply(this, how); one.pause();
          fly.push(one); return one; }; return true; })()`);
      await mouse('mouseReleased', { x: from.x + dx, y: from.y + dy });
      await until(() => evaluate(state), (/** @type {string} */ now) => now !== was);
      await until(() => evaluate('fly.length'), (/** @type {number} */ n) => n > 1);
      await paint();
      ok(await evaluate(end) < high - 50, 'the page is shorter');
      const after = `[...document.querySelectorAll('main > *')].filter((el) => !el.closest('.inspector')
        && document.querySelector('bp-agility').compareDocumentPosition(el) & 4 && el.checkVisibility())
        .map((el) => Math.round(el.getBoundingClientRect().top + scrollY))`;
      const tops = [];
      for (let ms = 0; ms <= 260; ms += 20) {
        await evaluate(`fly.forEach((a) => { a.currentTime = ${ms}; }); true`);
        deepEqual(await evaluate(OVER), [], `at ${ms} ms`);
        tops.push(await evaluate(after));
      }
      t.diagnostic(JSON.stringify(tops));
      await evaluate('fly.forEach((a) => a.finish()); true');
      await paint();
      equal(await evaluate(`getComputedStyle(${canvas}).marginBottom`), '0px', 'nothing is left');
    });
}

test('Escape gives the old size back, and stores nothing', OPTIONS, async (t) => {
  const me = await openPage(t), { evaluate, mouse, paint, key } = me, from = await take(me, 'b5', 'se');
  const box = `(() => { const r = ${node('b5')}.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]
    .map(Math.round); })()`, was = [await evaluate(state), await evaluate(box)];
  await mouse('mousePressed', from, 1);
  for (const part of [0.3, 0.6, 1]) {
    await mouse('mouseMoved', { x: from.x - 300 * part, y: from.y - 170 * part }, 1);
    await paint();
  }
  ok((await evaluate(box))[2] < was[1][2] - 200, 'it is smaller');
  await key('Escape');
  await evaluate('new Promise((done) => setTimeout(() => done(true), 500))');
  await mouse('mouseReleased', { x: from.x - 300, y: from.y - 170 });
  deepEqual([await evaluate(state), await evaluate(box)], was);
  deepEqual(await evaluate(left('b5')), ['', '', '', 0]);
});

test('60 blocks: what a frame costs while a long text breaks its lines anew', OPTIONS, async (t) => {
  const texts = Array.from({ length: 60 }, (_, i) => i === 7 ? 'The water comes from the harbour. '.repeat(120) : '')
    .map((text) => text || undefined);
  const me = await openPage(t, 60, 1440, 'light', /** @type {any} */ (texts)), { evaluate, mouse, paint } = me;
  const from = await take(me, 'b7', 'e');
  await mouse('mousePressed', from, 1);
  for (let i = 1; i <= 60; i++) {
    await mouse('mouseMoved', { x: from.x - 6 * i, y: from.y }, 1);
    await paint();
  }
  const took = (await evaluate('stop()')).map((/** @type {any} */ f) => f.took).slice(1), first = took.slice(0, 6);
  await mouse('mouseReleased', { x: from.x - 360, y: from.y });
  const rest = took.slice(6).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
  t.diagnostic(`the first frames ${first.map((/** @type {number} */ n) => n.toFixed(0))}, then middle ${
    rest[rest.length >> 1].toFixed(1)}, worst ${rest.at(-1).toFixed(1)} ms`);
  equal(took.length > 60, true, `${took.length} frames`);
  // In milliseconds it is a demand only in a lab, where nothing else runs on the machine.
  if (!process.env.AGILITY_EVIDENCE_DIR) return;
  ok(Math.max(...first) <= 100 && rest.at(-1) <= 34, `${Math.max(...first)} and ${rest.at(-1)} ms`);
});
