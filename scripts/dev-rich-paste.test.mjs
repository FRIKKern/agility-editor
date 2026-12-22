// Text pasted from Word and from a web page into a paragraph that already has italic and a link, and Japanese typed
// through an input method: every word is kept, saved, there after a reload, and taken back by one Undo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { caret, TEXT, writing } from '../test-support/rich-writing.mjs';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { findChrome } from './lib/chrome.mjs';

const GUIDE = 'https://example.org/guide', PLAN = 'https://example.org/plan';
const RUNS = [{ text: 'Read ' }, { text: 'the guide', italic: true, href: GUIDE }, { text: ' first.' }];
const WORD = '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head>'
  + '<body><!--StartFragment--><p class=MsoNormal><b>Loud</b> and <i>quiet</i> words<o:p></o:p></p>'
  + '<p class=MsoNormal>with <a href="https://example.org/plan">the plan</a>.<o:p></o:p></p><!--EndFragment--></body>'
  + '</html>';
const WEB = '<meta charset="utf-8"><h2 style="color:red">Loud</h2><p>and <em>quiet</em> <u>words</u></p>'
  + '<p>with <a href="https://example.org/plan">the plan</a>. <a href="javascript:alert(1)">A trap</a></p>';
const bare = (text) => text.replace(/\s+/g, '');

const cases = /** @type {const} */ ([
  ['Word', WORD, 'Loud and quiet words\nwith the plan.', 'Loud and quiet words with the plan.'],
  ['a web page', WEB, 'Loud\nand quiet words\nwith the plan. A trap',
    'Loud and quiet words with the plan. A trap'],
]);
for (const [from, html, plain, words] of cases) for (const at of [5, 21]) test(`pasted from ${from}, at ${at}`, {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const page = await writing(t, 1440, 'light', { content: portableParagraph(RUNS) });
  const { evaluate, press, move, open, saved } = page;
  await page.loaded();
  const before = await saved(), ids = before.blocks.map((b) => b.id);
  await open(1);
  await move('Home', 1);
  assert.deepEqual(await evaluate(caret), [0, ''], 'Home goes to the start of the line');
  await move('ArrowRight', at);
  assert.deepEqual(await evaluate(caret), [at, '']);
  await evaluate(`(() => { const data = new DataTransfer();
    data.setData('text/html', ${JSON.stringify(html)}); data.setData('text/plain', ${JSON.stringify(plain)});
    ${TEXT}.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await sleep(300);
  assert.deepEqual(await saved(), before, 'nothing is saved while the text is open');
  await press('Escape');
  await until(async () => JSON.stringify(await saved()).includes('Loud'), 'the pasted words');
  const now = await saved(), first = now.blocks.findIndex((b) => b.id === 'p1');
  const added = now.blocks.filter((b) => b.id === 'p1' || !ids.includes(b.id));
  assert.deepEqual(now.blocks.slice(first, first + added.length), added, 'the new paragraphs follow the first');
  const runs = added.flatMap((b) => b.text != null ? [{ text: b.text, marks: [] }] : b.content.blocks[0].content);
  const all = RUNS.map((run) => run.text).join('');
  assert.equal(bare(runs.map((run) => run.text).join('')), bare(all.slice(0, at) + words + all.slice(at)));
  const marked = (type) => runs.filter((run) => run.marks.some((m) => m.type === type));
  const joined = (list) => bare(list.map((run) => run.text).join(''));
  assert.equal(joined(marked('italic')), at === 5 ? 'quiettheguide' : 'theguidequiet');
  assert.deepEqual([...new Set(marked('link').map((run) => run.marks.find((m) => m.type === 'link').href))].sort(),
    [GUIDE, PLAN]);
  assert.equal(joined(marked('link')), at === 5 ? 'theplantheguide' : 'theguidetheplan');
  const kinds = new Set(runs.flatMap((run) => run.marks.map((m) => m.type)));
  assert.deepEqual([...kinds].sort(), ['italic', 'link'], 'nothing else came along');

  await page.settled(JSON.stringify(now.blocks));
  await page.send('Page.reload');
  await page.ready();
  assert.deepEqual(await evaluate(`${EDITOR}.section.blocks`), now.blocks, 'the same after a reload');
  for (const [side, want] of [['undo', before], ['redo', now], ['undo', before]]) {
    assert.ok(await evaluate(`${EDITOR}.${side}()`));
    await page.settled(JSON.stringify(want.blocks));
  }
});

for (const width of [1440, 390]) test(`cells with a picture on the clipboard are refused aloud at ${width}`, {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const page = await writing(t, width, 'light', { content: portableParagraph(RUNS) });
  const { evaluate, press, type, move, open, saved, block } = page;
  await page.loaded();
  const before = await saved();
  await open(1);
  await move('End', 1);
  const words = await evaluate(`${TEXT}.innerHTML`);
  await evaluate(`(() => { const data = new DataTransfer();
    data.setData('text/html', '<table><tr><td>North</td><td>12</td></tr></table>');
    data.setData('text/plain', 'North\\t12');
    data.items.add(new File(['x'], 'cells.png', { type: 'image/png' }));
    ${TEXT}.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await sleep(300);
  await page.shot('rich-paste-refused');
  const note = await evaluate(`(() => { const n = document.querySelector('[data-slot=agility-key-note]');
    const r = n.getBoundingClientRect(), at = [];
    n.style.pointerEvents = 'auto'; // Presses pass through it. Only so can it be found.
    for (const x of [r.left + 2, r.right - 2]) for (const y of [r.top + 2, r.bottom - 2]) at.push([x, y]);
    const onTop = at.every(([x, y]) => n.contains(document.elementFromPoint(x, y)));
    n.style.pointerEvents = 'none';
    return { text: n.textContent, onTop, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth
      && r.bottom <= innerHeight, clear: r.top >= ${TEXT}.getBoundingClientRect().bottom - 1
      || r.bottom <= ${TEXT}.getBoundingClientRect().top + 1 }; })()`);
  t.diagnostic(JSON.stringify(note));
  assert.match(note.text, /^Nothing was pasted\./);
  assert.deepEqual([note.onTop, note.inside, note.clear], [true, true, true], 'seen whole, over none of the words');
  assert.equal(await evaluate(`${TEXT}.innerHTML`), words, 'the page shows the same words');
  assert.deepEqual(await saved(), before);
  await type('!');
  await press('Escape');
  await until(async () => JSON.stringify(await block()).includes('first.!'), 'the words typed after it');
  assert.deepEqual((await block()).content, portableParagraph([...RUNS.slice(0, 2), { text: ' first.!' }]));
});

test('plain text with Markdown signs is saved sign for sign', { timeout: 60000, skip: !findChrome() }, async (t) => {
  const page = await writing(t, 1440, 'light', 'Start:'), { evaluate, press, move, open, saved } = page;
  const lines = ['- [ ] task', '# head', '1. first', '*word*', 'a_b_c', 'A. Hansen wrote', '> said', '```', 'let a',
    '```'];
  await page.loaded();
  const before = await saved();
  await open(1);
  await move('End', 1);
  await evaluate(`(() => { const data = new DataTransfer();
    data.setData('text/plain', ${JSON.stringify(lines.join('\n'))});
    ${TEXT}.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await sleep(300);
  await press('Escape');
  await until(async () => JSON.stringify(await saved()).includes('Hansen'), 'the pasted words');
  const { blocks } = await saved();
  const words = blocks.filter((b) => b.type === 'paragraph').map((b) => b.text ?? b.content);
  t.diagnostic(JSON.stringify(words));
  assert.deepEqual(words, [`Start:${lines.join('\n')}`], 'one paragraph, with a line break at each line end');
  await page.settled(JSON.stringify(blocks));
  assert.ok(await evaluate(`${EDITOR}.undo()`));
  await page.settled(JSON.stringify(before.blocks));
});

test('Japanese through an input method, after formatted words', { timeout: 90000, skip: !findChrome() }, async (t) => {
  const page = await writing(t, 1440, 'light', { content: portableParagraph(RUNS) });
  const { evaluate, send, press, type, move, open, saved, block } = page;
  await page.loaded();
  const before = await saved();
  await open(1);
  await move('End', 1);
  await send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 });
  await sleep(80);
  assert.equal(await evaluate(`${TEXT}.textContent`), 'Read the guide first.にほん');
  assert.equal(await evaluate(`${TEXT}.closest('bp-paper-canvas').getAttribute('data-agility-unsaved')`), 'true');
  assert.deepEqual(await saved(), before);
  await send('Input.insertText', { text: '日本' });
  await type('!');
  await press('Escape');
  await until(async () => JSON.stringify(await block()).includes('日本'), 'the typed words');
  assert.deepEqual((await block()).content, portableParagraph([...RUNS.slice(0, 2), { text: ' first.日本!' }]));
});
