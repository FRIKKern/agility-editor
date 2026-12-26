// In Chrome with a mouse: while a block is carried in an article, in every frame that is drawn, no words of the others
// lie under what is in the hand, and the open place lies behind none of them. What it is carried past goes over it.
// Let go, or given up, nothing of it is left on the page. A short text and a tall picture are carried, each
// past the other. With AGILITY_EVIDENCE_DIR it saves what each step looks like: soft-<what>-<width>-<n>.jpg.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

/** Writes down what is wrong in each frame, from now until `seen()`: once for each thing, with how much. */
const WATCH = `(() => {
  const canvas = document.querySelector('[data-slot=agility-canvas]'), wrong = new Map(), was = { places: 0, past: 0 };
  let frames = 0, on = true;
  const lines = (block) => { const range = document.createRange(), out = [];
    for (const part of block.querySelectorAll('p, h1, h2, h3, li, blockquote, figcaption')) {
      range.selectNodeContents(part); out.push(...range.getClientRects()); }
    return out; };
  const over = (a, b) => Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left),
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const say = (what, by) => { if (by > 1) wrong.set(what, Math.max(by, wrong.get(what) ?? 0)); };
  const look = () => {
    if (!on) return;
    requestAnimationFrame(look);
    // Words lie on paper. What has none is its own card.
    const cards = [...document.querySelectorAll('[data-held] > div')].map((el) =>
      (el.querySelector(':scope > [aria-hidden=true]:not([data-block-id]) > :last-child')
        ?? el.querySelector('[data-block-id] > :first-child')).getBoundingClientRect());
    if (!cards.length) return;
    frames++;
    const held = [...document.querySelectorAll('[data-held] [data-block-id]')].map((el) => el.dataset.blockId);
    const places = [...canvas.querySelectorAll('[data-slot=agility-place]')]
      .filter((el) => Number(getComputedStyle(el).opacity) > 0.02).map((el) => el.getBoundingClientRect());
    was.places += places.length;
    for (const block of canvas.querySelectorAll('[data-slot=agility-block]')) {
      const id = block.dataset.blockId;
      if (held.includes(id)) continue;
      const twin = document.querySelector('[data-past] [data-block-id="' + id + '"]');
      const seen = Number(getComputedStyle(block).opacity);
      if (twin) was.past++;
      if (twin ? seen > 0 : seen < 1) say(id + (twin ? ' is seen twice' : ' is not seen'), 2);
      const own = lines(block), all = twin ? lines(twin) : own;
      if (twin && own.length) say(id + ' is another place than its picture', Math.abs(own[0].top - all[0].top));
      for (const line of all) {
        if (!twin) for (const card of cards) say(id + ' under the card', over(line, card));
        for (const place of places) say(id + ' on the open place', over(line, place));
      }
    }
  };
  requestAnimationFrame(look);
  window.seen = () => { on = false; return { frames, ...was, wrong: Object.fromEntries(wrong) }; };
  return true; })()`;

/** What a drag may leave behind. */
const LEFT = `(() => [...document.querySelectorAll('[data-held], [data-above], [data-past],'
  + '[data-slot=agility-place], [data-slot=agility-ghost]')].map((el) => el.outerHTML.slice(0, 80)).concat(
  [...document.querySelectorAll('[data-slot=agility-canvas] > [data-slot=agility-block]')].flatMap((el) =>
    ['transform', 'opacity', 'outline', 'background', 'borderColor', 'boxShadow'].filter((name) => el.style[name])
      .concat(el.querySelector(':scope > [aria-hidden]:not([data-resize], [data-grip], span)') ? ['a sheet'] : [],
        el.firstElementChild.style.visibility || []).map((what) => el.dataset.blockId + ' ' + what))))()`;

/** What is carried, past what, and which way. b3 and b4 are texts, and b5 is a picture.
 * @type {[what: string, id: string, past: string, way: number][]} */
const DRAGS = [['a text past a short text', 'b3', 'b4', 1], ['a text past a tall picture', 'b4', 'b5', 1],
  ['a tall picture past a short text', 'b5', 'b4', -1], ['a tall picture past a text below it', 'b5', 'b6', 1]];

for (const width of [1440, 390]) for (const [what, id, past, way] of DRAGS) {
  test(`at ${width} px ${what}: no words lie under it, and none on the open place`, OPTIONS, async (t) => {
    const { evaluate, key, mouse, order, paint, send, spot } = await openPage(t, 14, width);
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    let shots = 0;
    const shot = async () => {
      if (!dir) return;
      await mkdir(dir, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
      const name = `soft-${what.replaceAll(' ', '-')}-${width}-${String(shots++).padStart(3, '0')}.jpg`;
      await writeFile(join(dir, name), Buffer.from(data, 'base64'));
    };
    await evaluate(`${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
    await paint();
    const from = await spot(id), was = await order(), rect = 'getBoundingClientRect()';
    // So far that its edge in front is past the middle of the other, and then some.
    const far = await evaluate(`(() => { const a = ${node(id)}.${rect}, b = ${node(past)}.${rect};
      return (b.top + b.bottom) / 2 - (${way} > 0 ? a.bottom : a.top) + ${way} * 24; })()`);
    const to = { x: from.x + 12, y: Math.max(12, Math.min(880, from.y + far)) };
    /** @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} steps */
    const go = async (a, b, steps) => {
      for (let i = 1; i <= steps; i++) {
        await mouse('mouseMoved', { x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps }, 1);
        await paint();
        await shot();
      }
    };
    /** Longer than all that glides, a step at a time. */
    const rest = async () => { for (let i = 0; i < 12; i++) { await evaluate(
      'new Promise((done) => setTimeout(() => done(true), 34))'); await shot(); } };
    await evaluate(WATCH);
    await mouse('mousePressed', from, 1);
    await go(from, to, 24);
    await rest();
    // A hand that changes its mind, and turns again before all have come to rest.
    await go(to, from, 8);
    await go(from, to, 8);
    await rest();
    const seen = await evaluate('seen()');
    t.diagnostic(JSON.stringify(seen));
    ok(seen.frames > 30 && seen.places > 10, `${seen.frames} frames, ${seen.places} with the open place`);
    ok(seen.past > 3, `${seen.past} frames with one on its way past`);
    deepEqual(seen.wrong, {});
    await mouse('mouseReleased', to);
    const now = await until(order, (/** @type {string} */ next) => next !== was);
    equal(now.indexOf(id) > now.indexOf(past), way > 0, now);
    await rest();
    deepEqual(await until(() => evaluate(LEFT), (/** @type {string[]} */ left) => !left.length), []);
    // And given up in mid-air it is as if it had never been.
    const again = await spot(id), up = { x: again.x, y: again.y - way * 90 };
    await mouse('mousePressed', again, 1);
    await go(again, up, 6);
    await key('Escape');
    await mouse('mouseReleased', up);
    await rest();
    deepEqual([await order(), await until(() => evaluate(LEFT), (/** @type {string[]} */ left) => !left.length)],
      [now, []]);
  });
}
