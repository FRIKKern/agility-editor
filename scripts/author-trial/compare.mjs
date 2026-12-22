// The same three pages on main and on the branch: a row of uneven columns at 1280 px, pictures in a row in the email,
// and a long word in a narrow column in a wide typeface. It measures and takes pictures; it judges nothing.
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';
const { lookTab, query, until } = await import(resolve('test-support/look-tab.mjs'));
const { mailCopyIn, pressMailToggle } = await import(resolve('test-support/mail-frame.mjs'));
const TREE = basename(process.cwd()), OUT = process.env.AGILITY_EVIDENCE_DIR;
const EDITOR = '[data-slot=agility-canvas]:not([hidden])', READY = "document.querySelector('bp-agility')?.readOnly === false";
const SRC = '/media/start-shape.png';
const title = { id: 'title', type: 'heading', level: 1, heading: 'A day by the river', wide: [1, 5, 2, 21], compact: [1, 1, 2, 9] };
let low = 2;
const at = (block, wide) => ({ ...block, wide, compact: [low, 1, ++low, 9] });
const words = (id, heading, [from, to], row) => [
  at({ id: `${id}-p`, type: 'figure', src: SRC, alt: 'A shape' }, [row, from, row + 1, to]),
  at({ id: `${id}-h`, type: 'heading', level: 3, heading }, [row + 1, from, row + 2, to]),
  at({ id: `${id}-t`, type: 'paragraph', text: 'Rent one for an hour or a day. We open when the ice is gone.' }, [row + 2, from, row + 3, to])];
const note = (t, what, value) => t.diagnostic(`${TREE} ${what}: ${JSON.stringify(value)}`);
const WHERE = (root, ids) => `${JSON.stringify(ids)}.map((id) => { const e = document.querySelector('${root} [data-block-id="' + id + '"]')
  ?? document.querySelector('${root} [data-block="' + id + '"]'); const b = e?.getBoundingClientRect();
  return b && [Math.round(b.left), Math.round(b.top), Math.round(b.width)]; })`;

test('uneven at 1280', { timeout: 120000 }, async (t) => {
  const page = [title, ...words('a', 'Boats', [5, 9], 2), ...words('b', 'Bikes', [9, 15], 2), ...words('c', 'Skis', [15, 21], 2)];
  const { view, open, evaluate, capture } = await lookTab(t, page, OUT);
  await view(1280, 'light');
  await open('/live', `!!${query('[data-block="c-t"]')}`, 'light');
  note(t, 'uneven reader [left, top, width]', await evaluate(WHERE('[data-section]', ['a-h', 'b-h', 'c-h'])));
  await capture(`uneven-reader-1280-${TREE}`, '[data-section]');
  await open('/', READY, 'light');
  note(t, 'uneven editor', [await evaluate(`${query(EDITOR)}.dataset.viewport`), await evaluate(WHERE(EDITOR, ['a-h', 'b-h', 'c-h']))]);
  await capture(`uneven-editor-1280-${TREE}`, EDITOR);
});

test('pictures in the email', { timeout: 120000 }, async (t) => {
  const pic = (id, wide) => at({ id, type: 'figure', src: SRC, alt: 'A shape' }, wide);
  const page = [title, pic('one', [2, 5, 3, 21]), pic('two', [3, 5, 4, 21]),
    at({ id: 'text', type: 'paragraph', text: 'Words between.' }, [4, 5, 5, 21]),
    pic('left', [5, 4, 6, 10]), pic('mid', [5, 10, 6, 16]), pic('right', [5, 16, 6, 22])];
  const { view, open, evaluate, capture, choose, pick, send } = await lookTab(t, page, OUT);
  await view(1440, 'light', 2600);
  await open('/', READY, 'light');
  await choose('email');
  await pressMailToggle({ evaluate, send }, '#mail-preview [aria-label="Load images"] [data-slot=button]', true);
  for (const size of ['desktop', 'mobile']) {
    await pick('Email width', size);
    const boxes = await until(() => evaluate(`(async () => { const doc = await ${mailCopyIn()};
      const all = ['one', 'two', 'left', 'mid', 'right'].map((id) => doc.querySelector('[data-block-id="' + id + '"] img'));
      if (!all.every((i) => i?.complete && i.naturalWidth)) return;
      return all.map((i) => { const b = i.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }); })()`), Array.isArray);
    note(t, `email ${size} [left, top, right, bottom] one two left mid right`, boxes);
    await capture(`pictures-email-${size}-${TREE}`, '#mail-preview [data-slot=agility-mail-stage]');
  }
});

test('a long word', { timeout: 120000 }, async (t) => {
  const page = [title, ...words('a', 'Boats', [4, 10], 2), ...words('b', 'Bikes', [10, 16], 2), ...words('c', 'Redningsvestutleie', [16, 22], 2)];
  const { view, open, evaluate, capture } = await lookTab(t, page, OUT);
  await view(1024, 'light');
  await open('/live', `!!${query('[data-block="c-t"]')}`, 'light');
  for (const face of ['own', 'wide']) {
    if (face === 'wide') await evaluate(`{ const s = document.createElement('style');
      s.textContent = '[data-section] * { font-family: "DejaVu Serif", Georgia, serif !important }'; document.head.append(s); }`);
    note(t, `long word, ${face} typeface [lines, width of the column]`, await evaluate(`(() => {
      const e = document.querySelector('[data-block="c-h"]'), r = document.createRange(); r.selectNodeContents(e);
      return [new Set([...r.getClientRects()].filter((b) => b.width).map((b) => Math.round(b.top))).size, Math.round(e.getBoundingClientRect().width)]; })()`));
  }
  await capture(`word-reader-1024-wide-${TREE}`, '[data-section]');
});
