// For a measurement, never merged. One round of measure-hold-still.mjs: a page of its own, a form that has grown or
// not, a glide, a press that is aimed while the page glides, and five letters.
import { setTimeout as sleep } from 'node:timers/promises';
import { openTab } from '../test-support/details.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { takeBlock } from '../test-support/grip.mjs';
import { grow, OVER } from '../test-support/press-grow.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import { WORD } from './measure-hold-still-read.mjs';
import { CHANGED, reset } from './measure-hold-still-reset.mjs';

const WIDTH = 375, HEIGHT = 790, SLOW = 4, TICK = 16, HOLD = 80;
const LINK = 'bp-agility [data-slot=agility-block][data-block-id="a1"]';
const AT = { label: '.inspector [name=label]', href: '.inspector [data-block-type=action] [name=href]',
  Apply: '.inspector ui-button[aria-label=Apply] [data-slot=button]' };

/** Runs in the page: what each part of a press met, and where each thing stood. */
const MARKS = `(() => {
  const at = ${JSON.stringify(AT)}, marks = window.holdMarks = [];
  const form = document.querySelector('.inspector'), find = (one) => document.querySelector(at[one]);
  const top = (one) => Math.round(find(one).getBoundingClientRect().top * 10) / 10;
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) addEventListener(type, ({ target }) => {
    marks.push({ type, ms: Math.round(performance.now()), y: scrollY, high: form.offsetHeight,
      on: Object.keys(at).find((one) => find(one).contains(target)) ?? '',
      name: ['label', 'href'].find((one) => find(one).closest('ui-field').querySelector('ui-field-label')
        .contains(target)) ?? '',
      what: target.localName + ' ' + (target.dataset?.slot ?? target.className),
      tops: { label: top('label'), href: top('href'), Apply: top('Apply') } });
  }, true);
  const words = () => [...document.querySelectorAll('input, textarea')].map((one) => [one, one.value]);
  const section = () => JSON.stringify(document.querySelector('bp-agility').section);
  const page = section(), was = { label: find('label').value, href: find('href').value };
  // Two of the letters side by side stand nowhere on the page from before.
  const typed = (words) => ${JSON.stringify(WORD)}.split('').some((letter, n, all) =>
    n && words.includes(all[n - 1] + letter));
  window.holdTold = (one) => ({ was: was[one], now: find(one).value, focused: document.activeElement === find(one),
    focus: document.activeElement.localName + ' ' + (document.activeElement.dataset?.slot ?? ''),
    others: words().filter(([box, value]) => box !== find(one) && typed(value))
      .map(([box, value]) => (box.name || box.getAttribute('aria-label')) + ': ' + value.slice(0, 60)),
    page: section() !== page, inPage: typed(section()),
    applied: document.querySelector('bp-agility').section.blocks.find(({ id }) => id === 'a1').label });
})()`;

/** Runs in the page: where \`one\` stands now, brought clear of the form's edges first when it is asked for.
 * @param {string} one @param {boolean} bring */
const PLACE = (one, bring) => `(() => { const at = document.querySelector(${JSON.stringify(AT[one])});
  const form = document.querySelector('.inspector'), box = () => at.getBoundingClientRect();
  const foot = form.querySelector('[data-slot=agility-line-actions]').getBoundingClientRect().top;
  if (${bring}) form.scrollTop += box().top + box().height / 2 - (form.getBoundingClientRect().top + 32 + foot) / 2;
  const r = box(), x = r.left + Math.min(r.width / 2, 60), y = r.top + r.height / 2;
  return { x, y, seen: at.contains(document.elementFromPoint(x, y)) }; })()`;

/** @param {number} port @param {string} url @param {any} set */
export async function measure(port, url, { what, pace, form }) {
  await reset(url);
  const tab = await openTab(port), { send, evaluate } = tab, one = what === 'double' ? 'label' : what;
  const mouse = (/** @type {string} */ type, /** @type {object} */ more) =>
    send('Input.dispatchMouseEvent', { type, ...more });
  /** Up the page: 12 px in the first 16 ms, 7 % less in each that follows, some 170 px in all. */
  const glide = () => {
    /** @type {Promise<any>[]} */ const sent = [];
    let by = 12;
    /** @type {() => void} */ let over;
    const rest = new Promise((done) => { over = () => done(undefined); });
    const timer = setInterval(() => {
      sent.push(mouse('mouseWheel', { ...OVER, deltaX: 0, deltaY: -by }).catch(() => {}));
      if ((by *= 0.93) < 0.5) { clearInterval(timer); over(); }
    }, TICK);
    return async () => { await rest; await Promise.all(sent); };
  };
  const press = async (/** @type {{ x: number, y: number }} */ { x, y }, clickCount = 1) => {
    await mouse('mousePressed', { x, y, button: 'left', clickCount });
    await sleep(HOLD);
    await mouse('mouseReleased', { x, y, button: 'left', clickCount });
  };
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
    await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1,
      mobile: false });
    await send('Page.navigate', { url });
    await until(() => evaluate(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly
      === false && !!customElements.get('ui-select')
      && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
      .catch(() => false), 'the editor');
    const room = () => evaluate(`window.pressRoom(${JSON.stringify(LINK)})`);
    if (form === 'grown') await grow(tab, LINK);
    else {
      // The form takes room only as a block is chosen, never as the page scrolls: chosen first, it stays at its cap.
      await takeBlock(tab, LINK);
      await until(async () => (await room()).open, 'the form');
      await sleep(300);
      await mouse('mouseMoved', OVER);
      for (let n = 0; n < 6; n++) {
        await mouse('mouseWheel', { ...OVER, deltaX: 0, deltaY: 40 });
        await sleep(TICK);
      }
      await sleep(500);
    }
    if (what === 'Apply') {
      // Something to apply. The page itself is not scrolled.
      await evaluate(`(() => { const box = document.querySelector(${JSON.stringify(AT.label)});
        box.focus({ preventScroll: true }); box.value = '${CHANGED}';
        box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await sleep(200);
    }
    const start = await room();
    if (pace === 'slow') await send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    await evaluate(MARKS);
    if (await evaluate("window.holdTold('label').applied") === CHANGED) throw new Error('the page had it already');
    const over = glide();
    await sleep(200);
    const aimed = await evaluate(PLACE(one, one !== 'label'));
    if (what !== 'Apply') {
      await mouse('mouseMoved', { x: aimed.x - 3, y: aimed.y });
      await sleep(40);
      await mouse('mouseMoved', { x: aimed.x, y: aimed.y });
      await sleep(40);
    }
    await press(aimed);
    if (what === 'double') {
      await sleep(100);
      await press(aimed, 2);
    }
    await over();
    await sleep(250);
    if (what !== 'Apply') {
      for (const key of WORD) {
        const code = `Key${key.toUpperCase()}`, windowsVirtualKeyCode = key.toUpperCase().charCodeAt(0);
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text: key });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
        await sleep(40);
      }
    }
    // The form has its height again by then, also after a double-click.
    await sleep(500);
    const told = await evaluate(`window.holdTold('${what === 'Apply' ? 'label' : one}')`);
    return { start: { y: start.y, grown: start.grown, by: start.by }, aimed, marks: await evaluate('window.holdMarks'),
      told, end: await room() };
  } finally { await tab.close(); }
}
