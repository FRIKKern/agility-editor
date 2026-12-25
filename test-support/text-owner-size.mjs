// The window gets another size with the cursor in a field of the panel (docs/TEXT-OWNER.md, rule 3), where only a real
// layout can tell: the field and the row at the top stay where the author can see and press them while the layout
// waits, and the layout follows once they are done, also when they go on to the next field. That it waits is in
// text-owner-boxes.mjs, and every way out of a field in test/size-waits.test.mjs.
import { field, layout } from './details.mjs';
import { soon } from './text-owner-author.mjs';
import { PANEL, settle, through } from './text-owner-boxes.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** What the author can't see and press: the field, the row at the top with Undo, and the words that stand there, which
 * say what is saved and what isn't. Not the editor's own bar: a phone has Wide, Compact and View in More, and what is
 * left of that bar takes no press (writing-page.css). `saves`: a save is on its way, so there must be words.
 * @param {boolean} [saves] */
const covered = (saves = false) => `(() => {
  const at = document.activeElement;
  const undo = document.querySelector('.top ui-button[aria-label=Undo] [data-slot=button]');
  const words = [...document.querySelectorAll('.top [data-slot=agility-said-line] p')]
    .find((el) => el.getClientRects().length && el.innerText.trim());
  const seen = (el, x, y) => { const hit = document.elementFromPoint(x, y); return !!hit && el.contains(hit); };
  const [f, u, w] = [at, undo, words].map((el) => el?.getBoundingClientRect());
  return [seen(at, f.left + f.width / 2, f.top + Math.min(f.height / 2, 14)) ? '' : 'the field is out of sight',
    seen(undo.closest('[data-slot=toolbar]'), u.left + u.width / 2, u.top + u.height / 2) ? ''
      : 'the row with Undo is out of sight',
    (words ? seen(words, w.left + 8, w.top + Math.min(w.height / 2, 10)) : ${!saves}) ? ''
      : 'what the page says is out of sight'].filter(Boolean); })()`;
/** A phone or a small tablet held this way. @param {Author} a @param {number} width @param {number} height */
const held = async (a, width, height) => {
  await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await a.react(700);
};
const PORTRAIT = /** @type {const} */ ([390, 844]), LANDSCAPE = /** @type {const} */ ([844, 390]);

/** @type {import('./text-owner-saving.mjs').Case[]} */
export const SIZES = [
  { name: 'a phone is turned upright with a panel field open', at: 'page', start: { width: 844 }, async run(a) {
    await held(a, ...LANDSCAPE);
    const old = await a.view(), why = old === 'wide' ? [] : ['it does not start in Wide'];
    why.push(...await through(a, PANEL, async () => {
      await held(a, ...PORTRAIT);
      return [...await a.evaluate(covered()), ...await a.view() === old ? [] : ['the layout does not wait']];
    }));
    a.hold();
    await a.press('Tab');
    await a.sent();
    if (!await soon(async () => await a.view() === 'compact')) why.push('the layout waits for the next field too');
    await a.react(700);
    if (await a.evaluate('document.activeElement.name') !== 'level') why.push('the cursor is not in the next field');
    const gone = await a.during(() => a.evaluate(covered(true)));
    why.push(...gone.map((/** @type {string} */ each) => `after Tab ${each}`));
    return settle(a, PANEL.page(PANEL.after), why);
  } },
  { name: 'the layout follows the window once the panel field is left', at: 'page', async run(a) {
    await PANEL.open(a);
    await a.type(' And more');
    await a.resize(700);
    await a.react(500);
    await a.press('Escape');
    await a.rest();
    const why = await soon(async () => await a.view() === 'compact') ? [] : ['the layout never follows'];
    // Column is 1 in Compact and 5 in Wide. Tab selects all of it, and the layout comes then.
    await layout(a);
    await field(a, '[data-slot=agility-place-inspector] input[name=row]');
    await a.resize(1440);
    await a.react(500);
    await a.press('Tab');
    if (!await soon(async () => await a.view() === 'wide')) why.push('the layout does not follow after Tab');
    await a.react(200);
    await a.type('7');
    const typed = await a.evaluate('[document.activeElement.name, document.activeElement.value].join(" ")');
    if (typed !== 'col 7') why.push(`7 does not take the number’s place: ${typed}`);
    await a.press('Escape');
    await a.rest();
    return settle(a, PANEL.page(PANEL.after), why);
  } },
];
