// The pictures for the release text: a stored page with the article choice and three columns side by side, as readers
// see it at 1440, 900 and 390 px and as an email, and the email of one with an uneven row of two. The same file runs in the tree before the columns and in the one
// with them, each with its own code, and says what must stand beside each other in each. So no picture is taken of a
// page that isn't what the text says. It saves release-<where>.png in the folder of its tree.
import { equal } from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const own = (/** @type {string} */ path) => import(pathToFileURL(resolve(path)).href);
const { lookTab, query, until } = await own('test-support/look-tab.mjs');
const { mailCopyIn, pressMailToggle } = await own('test-support/mail-frame.mjs');
const after = !!(await own('src/model/article.js')).articleLook;
const CAPTURES = process.env.AGILITY_EVIDENCE_DIR ?? '';
const SRC = '/media/start-shape.png';
/** Whether the three stand beside each other. */
const BESIDE = { 1440: true, 900: !after, 390: false, desktop: !after, mobile: false, 'uneven-desktop': !after };

const COLUMNS = [['Rowing boats', 'For one to four people, by the hour or the day.'],
  ['Bikes', 'The path along the river is flat all the way to the mill.'],
  ['Skis', 'We wax them for you while you have something warm to drink.']];
/** A page with a picture, a heading and a text in each column, stored column by column. `lines`: each column's first and
 * last grid line. @param {number[][]} lines */
function page(lines) {
  let low = 1;
  const row = lines.flatMap(([left, right], c) => {
    const [heading, text] = COLUMNS[c], at = (/** @type {number} */ n) => [n, left, n + 1, right];
    return [{ id: `c${c}-0`, type: 'figure', src: SRC, alt: 'A shape', wide: at(3) },
      { id: `c${c}-1`, type: 'heading', level: 2, heading, wide: at(4) },
      { id: `c${c}-2`, type: 'paragraph', text, wide: at(5) }];
  });
  return [
    { id: 'title', type: 'heading', level: 1, heading: 'A quiet day on the river', wide: [1, 5, 2, 21] },
    { id: 'lead', type: 'paragraph', text: 'Rent what you need for an hour or a day. We open when the ice is gone.',
      wide: [2, 5, 3, 21] }, ...row,
    { id: 'after', type: 'paragraph', text: 'Children under twelve need a grown-up with them.', wide: [6, 5, 7, 21] },
    { id: 'button', type: 'action', label: 'See prices', href: '/prices', wide: [7, 5, 8, 21] },
  ].map((block) => ({ ...block, compact: [low, 1, ++low, 9] }));
}
export const THREE = page([[4, 10], [10, 16], [16, 22]]);
/** The narrow one gets between 120 px, the old limit, and 200, the new one, in the email. */
export const UNEVEN = page([[5, 10], [10, 21]]);

/** Where each column's heading starts, across and down. @param {string} root @param {number} count */
const HEADS = (root, count) => `(async () => { const doc = await ${root};
  if (!doc) return null;
  await doc.fonts.ready;
  if (![...doc.images].every((image) => image.complete && image.naturalWidth)) return null;
  const heads = ['c0-1', 'c1-1', 'c2-1'].slice(0, ${count}).map((id) => doc.querySelector('[data-block-id="' + id + '"], [data-block="' + id + '"]'));
  if (heads.includes(null)) return null;
  return heads.map((node) => { const { left, top } = node.getBoundingClientRect(); return [Math.round(left), Math.round(top)]; });
})()`;
const isBeside = (/** @type {number[][]} */ heads) => heads.slice(1).every(([left, top], i) =>
  heads[i][0] < left && Math.abs(heads[i][1] - top) < 2);

if (!process.env.NO_CHROME) test('an older page with three side by side, for the release text', { timeout: 200000 }, async (t) => {
  const { view, open, evaluate, choose, pick, capture, send, seed } = await lookTab(t, THREE, CAPTURES);
  /** @type {string[]} */ const wrong = [];
  const judge = (/** @type {string} */ where, /** @type {number[][]} */ heads) => {
    const beside = isBeside(heads);
    t.diagnostic(`${after ? 'after' : 'before'}, ${where}: ${beside ? 'beside' : 'below'} each other ${JSON.stringify(heads)}`);
    if (beside !== BESIDE[where]) wrong.push(`${where}: ${JSON.stringify(heads)}`);
  };
  for (const width of [1440, 900, 390]) {
    await view(width, 'light');
    await open('/live', `!!${query('[data-block="button"]')}`, 'light');
    judge(String(width), await until(() => evaluate(HEADS('document', 3)), Boolean));
    // The whole width a reader has, not only the section: at 900 px what stands round it is part of the change.
    const height = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 } });
    if (CAPTURES) await writeFile(join(CAPTURES, `release-${width}.png`), Buffer.from(data, 'base64'));
  }
  for (const [name, blocks, sizes] of /** @type {const} */ ([['', THREE, ['desktop', 'mobile']],
    ['uneven-', UNEVEN, ['desktop']]])) {
    if (name) await seed(blocks);
    await view(1440, 'light', 2600);
    await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
    await choose('email');
    await pressMailToggle({ evaluate, send }, '#mail-preview [aria-label="Load images"] [data-slot=button]', true);
    for (const size of sizes) {
      await pick('Email width', size);
      judge(name + size, await until(() => evaluate(HEADS(mailCopyIn(), name ? 2 : 3)), Boolean));
      await evaluate(`{ const copy = document.querySelector('iframe[data-mail-copy]');
        for (const one of document.body.children) if (one !== copy) one.style.visibility = 'hidden';
        copy.style.cssText += '; visibility: visible; z-index: 99; height: 0';
        copy.style.height = copy.contentDocument.documentElement.scrollHeight + 'px'; }`);
      await capture(`release-email-${name}${size}`, 'iframe[data-mail-copy]');
      await evaluate(`document.querySelector('iframe[data-mail-copy]').remove();
        for (const one of document.body.children) one.style.visibility = ''`);
    }
  }
  equal(wrong.join('\n'), '');
});
