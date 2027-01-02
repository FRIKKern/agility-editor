// In Chrome: Undo and Redo of a move are seen to go. In every frame that is drawn the block that flies is between where
// it was and where it goes, and only ever nearer, as are the ones that slide. A key, a press or a scroll in the middle
// ends it in that very moment, and nothing of it is left on the page. A short text and a tall picture are moved.
// With AGILITY_EVIDENCE_DIR it saves what each step looks like: undo-<what>-<width>-<n>.jpg.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { carry, editor, node, openPage, OPTIONS } from '../test-support/held-page.mjs';
import { until } from '../test-support/look-tab.mjs';

const BLOCKS = '[data-slot=agility-canvas] [data-slot=agility-block]';
/** Where the words of each block are on the page, by its id. */
const PLACES = `Object.fromEntries([...document.querySelectorAll('${BLOCKS}')].map((el) =>
  [el.dataset.blockId, el.firstElementChild.getBoundingClientRect().top + scrollY]))`;
/** The movements that are on their way. */
const GLIDES = `document.getAnimations().filter((one) => one.playState === 'running'
  && one.effect.target?.closest('${BLOCKS}') && one.effect.getKeyframes().some((key) => key.transform)).length`;
/** What a flight may leave behind. */
const LEFT = `[...document.querySelectorAll('${BLOCKS} > [aria-hidden]:not([data-resize], [data-grip], span),'
  + '[data-slot=agility-place]')].map((el) => el.outerHTML.slice(0, 80))`;

/** Takes a step, and writes down where all are, in each frame till nothing glides. @param {'undo' | 'redo'} step */
const watched = (step) => `new Promise((done) => {
  const was = ${PLACES}, frames = [];
  ${editor}.${step}();
  const order = ${editor}.section.blocks.map((b) => b.id).join();
  const look = () => {
    frames.push(${PLACES});
    if (frames.length < 200 && (${GLIDES} || frames.length < 3)) requestAnimationFrame(look);
    else done({ was, order, frames });
  };
  look();
})`;

/** b3 and b4 are texts, and b5 is a picture. @type {[what: string, id: string, past: string, way: number][]} */
const MOVES = [['a-text', 'b3', 'b4', 1], ['a-picture', 'b5', 'b4', -1]];
/** What comes in the middle, in the page itself, so that it is asked for in the same moment. */
const ENDS = {
  'a key': `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }))`,
  'a press': (/** @type {string} */ id) => `${node(id)}.dispatchEvent(new PointerEvent('pointerdown',
    { bubbles: true, cancelable: true, button: 2 }))`,
  'a scroll': `(scrollBy({ top: 40, behavior: 'instant' }), new Promise((done) => {
    requestAnimationFrame(() => done(true)); }))`,
};

for (const width of [1440, 390]) for (const [what, id, past, way] of MOVES) {
  test(`at ${width} px ${what} that was moved flies back, and there again`, OPTIONS, async (t) => {
    const me = await openPage(t, 14, width), { evaluate, order, paint, send, spot } = me;
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    let shots = 0;
    const shot = async () => {
      if (!dir) return;
      await mkdir(dir, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
      await writeFile(join(dir, `undo-${what}-${width}-${String(shots++).padStart(3, '0')}.jpg`),
        Buffer.from(data, 'base64'));
    };
    const rest = async () => {
      await until(() => evaluate(GLIDES), (/** @type {number} */ n) => n === 0);
      deepEqual(await until(() => evaluate(LEFT), (/** @type {string[]} */ left) => !left.length), []);
    };
    await evaluate(`${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`);
    await paint();
    const from = await spot(id), home = await order(), rect = 'getBoundingClientRect()';
    const far = await evaluate(`(() => { const a = ${node(id)}.${rect}, b = ${node(past)}.${rect};
      return (b.top + b.bottom) / 2 - (${way} > 0 ? a.bottom : a.top) + ${way} * 24; })()`);
    const to = { x: from.x + 12, y: Math.max(12, Math.min(880, from.y + far)) };
    await carry(me, from, to);
    await me.mouse('mouseReleased', to);
    const moved = await until(order, (/** @type {string} */ now) => now !== home);
    await rest();
    await shot();

    for (const [step, wanted] of /** @type {const} */ ([['undo', home], ['redo', moved]])) {
      const seen = await evaluate(watched(step)), end = seen.frames[seen.frames.length - 1];
      equal(seen.order, wanted, 'the step is in the page at once');
      ok(seen.frames.length > 4, `${seen.frames.length} frames`);
      ok(Math.abs(seen.was[id] - end[id]) > 20, 'it went somewhere');
      ok(Math.abs(seen.frames[0][id] - seen.was[id]) < 2, 'it begins where it was seen');
      for (const each of Object.keys(end)) {
        let left = Math.abs(seen.was[each] - end[each]) + 1.5;
        for (const [n, frame] of seen.frames.entries()) {
          const now = Math.abs(frame[each] - end[each]);
          ok(now <= left + 0.5, `${step}, frame ${n}: ${each} is ${now} px away, and was ${left}`);
          left = now;
        }
      }
      await rest();
      await shot();
    }

    for (const [name, how] of Object.entries(ENDS)) {
      const step = await order() === home ? 'redo' : 'undo';
      const seen = await evaluate(`(async () => {
        ${editor}.${step}();
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const flew = ${GLIDES};
        await ${typeof how === 'string' ? how : how(id)};
        const now = ${PLACES}, glides = ${GLIDES};
        await new Promise((done) => setTimeout(done, 500));
        return { flew, glides, now, end: ${PLACES} };
      })()`);
      ok(seen.flew > 0, `${name}: it was on its way`);
      equal(seen.glides, 0, `${name} ends it`);
      deepEqual(Object.keys(seen.now).filter((each) => Math.abs(seen.now[each] - seen.end[each]) > 1), [],
        `${name}: all are where they go, at once`);
      equal(await order(), step === 'redo' ? moved : home);
      await rest();
    }

    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const last = await order() === home ? 'redo' : 'undo';
    const calm = await evaluate(`(() => { ${editor}.${last}(); return ${GLIDES}; })()`);
    equal(calm, 0, 'with less motion asked for nothing glides');
  });
}
