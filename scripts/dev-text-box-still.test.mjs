// Opening and closing the text box of a block in an article leaves its words where they stand. A paragraph loses the
// direction of its words while the box holds them, so words from right to left are measured too. A quote is centred,
// whichever way it reads, open and closed. Each kind of block with a text box in place: heading, paragraph, quote and
// button.
import { equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { lookTab, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const EVIDENCE = process.env.AGILITY_EVIDENCE_DIR;
const BLOCKS = [
  { id: 'title', type: 'heading', level: 1, heading: 'At the market' },
  { id: 'part', type: 'heading', level: 2, heading: 'Come early' },
  { id: 'text', type: 'paragraph', text: 'The first strawberries arrive in the second week of June, and they sell out '
    + 'before eleven.' },
  { id: 'quote', type: 'quote', text: 'Good food needs little help.', attribution: 'A grower' },
  { id: 'arabic-part', type: 'heading', level: 2, heading: 'السوق في الصباح' },
  { id: 'arabic', type: 'paragraph', text: 'تصل الفراولة الأولى في الأسبوع الثاني من يونيو.' },
  { id: 'arabic-quote', type: 'quote', text: 'الطعام الجيد.', attribution: 'مزارع' },
  { id: 'button', type: 'action', label: 'See the map', href: '/map' },
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));

/** Where the words stand: their left edge, their right edge when they read from there, or their middle when centred.
 * A closed block is measured on its painted words, an open one on its box, whose lines are held to that edge. */
const STAND = (/** @type {string} */ id) => `(() => {
  const block = document.querySelector('[data-block-id=${id}]'), box = block.querySelector('[data-slot=agility-text]');
  const root = block.firstElementChild, host = root.localName === 'blockquote' ? root.firstElementChild : root;
  const style = getComputedStyle(box ?? host);
  let { left, right } = (box ?? host).getBoundingClientRect();
  if (box) {
    left += parseFloat(style.paddingLeft);
    right -= parseFloat(style.paddingRight);
  } else {
    const range = document.createRange();
    range.selectNodeContents(host);
    ({ left, right } = range.getBoundingClientRect());
  }
  const align = style.textAlign === 'center' ? 'middle' : style.direction === 'rtl' ? 'right' : 'left';
  return { open: !!box, align, at: align === 'middle' ? (left + right) / 2 : align === 'right' ? right : left };
})()`;

test('the words of a block stay where they stand when its text box opens and closes', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const tab = await lookTab(t, BLOCKS), { view, open, evaluate, send } = tab, { press } = keyboard(tab);
  const shot = async (/** @type {string} */ name) => {
    if (!EVIDENCE) return;
    await mkdir(EVIDENCE, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(EVIDENCE, `${name}.png`), Buffer.from(data, 'base64'));
  };
  /** @type {string[]} */ const moved = [];
  for (const width of [390, 768, 1440]) {
    await view(width, 'light');
    await open('/', "document.querySelector('bp-agility')?.readOnly === false", 'light');
    await evaluate('document.fonts.ready.then(() => true)');
    for (const { id } of BLOCKS) {
      equal(await evaluate(`document.querySelector('bp-agility').focusBlock('${id}')`), true, id);
      const before = await evaluate(STAND(id));
      equal(before.open, false, id);
      if (id.endsWith('quote')) await shot(`box-${width}-${id}-closed`);
      await press('Enter');
      const during = await until(() => evaluate(STAND(id)), (now) => now?.open);
      if (id.endsWith('quote')) await shot(`box-${width}-${id}-open`);
      await press('Escape');
      const after = await until(() => evaluate(STAND(id)), (now) => now && !now.open);
      const line = [before, during, after].map(({ align, at }) => `${align} ${Math.round(at * 10) / 10}`).join(' → ');
      console.log(width, id, line);
      ok(Number.isFinite(before.at + during.at + after.at), line);
      if ([during, after].some(({ align, at }) => align !== before.align || Math.abs(at - before.at) > 1)) {
        moved.push(`${width} ${id}: ${line}`);
      }
      equal(before.align === 'middle', id.endsWith('quote'), `${width} ${id}: ${line}`);
    }
  }
  equal(moved.join('\n'), '');
});
