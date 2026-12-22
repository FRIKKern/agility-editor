// Lab only: where the words the author reads stand in the window while pictures above them come, frame by frame.
import { test } from 'node:test';
import { EDITOR, lookName } from '../test-support/dev-looks.mjs';
import { gate, HERE, PLACE, reader } from '../test-support/reload-reader.mjs';

const RECORD = `window.frames_ = []; window.calls = []; {
  for (const [on, name] of [[window, 'scrollTo'], [window, 'scrollBy'], [Element.prototype, 'scrollIntoView']]) {
    const real = on[name]; on[name] = function (...a) { calls.push(name); return real.apply(this, a); }; }
  let last = ''; const look = () => { const b = document.querySelector('[data-block-id="${HERE}"]');
    const images = [...document.querySelectorAll('[data-slot=agility-canvas] img')];
    const now = [Math.round(scrollY), b && Math.round(b.getBoundingClientRect().top),
      images.filter((i) => i.naturalWidth).length, images.filter((i) => i.complete && i.naturalWidth).length,
      document.querySelector('bp-agility')?.style.minBlockSize ? 'kept' : '-'].join(' ');
    if (now !== last) frames_.push(Math.round(performance.now()) + ': ' + now); last = now;
    requestAnimationFrame(look); }; requestAnimationFrame(look); }`;
const TURNS = 3;
/** The most pictures that got their size in one and the same frame. */
const most = (frames) => { const sizes = frames.map((f) => Number(f.trim().split(' ').at(-3)));
  return Math.max(...sizes.map((n, i) => n - (sizes[i - 1] ?? 0))); };
const LOOKS = { 1440: [1440, 'wide', 'light', 16], 390: [390, 'compact', 'light', 16] };
for (const look of [/** @type {any} */ (LOOKS)[process.env.LAB_WIDTH ?? '390']]) {
  test(`words ${lookName(look)}`, { timeout: 800000 }, async (t) => {
    const me = await reader(t, look), start = await me.evaluate(PLACE);
    await me.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
    for (const slow of [1, 6]) for (const how of ['whole', 'parts', 'broken']) for (const scrolls of [false, true]) {
      // Without its last picture the page is another one: there is no place to come back to for one who waited.
      if (how === 'broken' && !scrolls) continue;
      for (let turn = 1; turn <= TURNS; turn++) {
        await me.send('Emulation.setCPUThrottlingRate', { rate: slow });
        const picture = gate();
        Object.assign(me.late, { picture: picture.kept, parts: how === 'parts', broken: how === 'broken' });
        await me.evaluate(`scrollTo({ top: ${start.y}, behavior: 'instant' })`);
        await me.still();
        await me.reload();
        await me.wait(`${EDITOR}?.readOnly === false && Math.round(scrollY) === ${start.y}`, 60000);
        if (scrolls) {
          await me.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200, y: 300, deltaX: 0, deltaY: -300 });
          await me.wait(`Math.round(scrollY) === ${start.y - 300}`);
        }
        const before = await me.evaluate(PLACE);
        picture.open();
        const after = await me.ready(how === 'broken' ? 2 : 3);
        const right = scrolls ? before.block : start.block;
        console.log(`STAND ${Math.abs(after.block - right) <= 2 ? 'right' : 'WRONG'} ${lookName(look)} cpu/${slow} ${
          how} ${scrolls ? 'scrolled' : 'waited'} ${turn}: words ${before.block} -> ${
          after.block}, y ${before.y} -> ${after.y}, calls ${await me.evaluate('calls.join()')}, most in one frame ${most(await me.evaluate('frames_'))} | ${
          (await me.evaluate('frames_')).slice(-7).join(' | ')}`);
        await me.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      }
    }
  });
}
