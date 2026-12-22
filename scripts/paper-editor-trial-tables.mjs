// Pasted tables, lists and headings keep every word, in real Chrome against the pinned editor bytes. The first cases
// (test-support/paste-cases.json) are shared with the editor's own tests; OWN adds Agility's. Nothing here is expected
// to fail or skipped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keyboard, openEditor } from '../test-support/dev-editor-tab.mjs';
import { cleanRuns, editorParagraphs } from '../src/model/editor-runs.js';
import { ID, serve, VOCABULARY } from './paper-editor-trial.mjs';
import { INTO, LINES_PASTED, NOTHING, OWN, SHARED, SIGNS } from './paper-editor-trial-cases.mjs';
import { PAGE } from './paper-editor-trial-page.mjs';

const LINKED = { text: 'Read the guide', italic: true, href: 'https://example.org/guide' };
const PLACES = {
  alone: { runs: [{ text: '' }], at: [0, 0], before: '', after: '' },
  middle: { runs: [{ text: 'Before the table and after it.' }], at: [17, 17], before: 'Before the table ',
    after: 'and after it.' },
  'over selection': { runs: [{ text: 'Before the table and after it.' }], at: [11, 16], before: 'Before the ',
    after: ' and after it.' },
  'in italic link': { runs: [{ text: 'A lamp. ' }, LINKED, { text: ' first.' }], at: [13, 13],
    before: 'A lamp. Read ', after: 'the guide first.' },
};

/** Every run of words in document order, a line end after each block. Ids are left out: redo may give new ones, and
 * the page never stores the editor's. */
function leaves(blocks) {
  /** @type {{ text: string, italic?: boolean, bold?: boolean, href?: string }[]} */ const out = [];
  const walk = (node, look) => {
    if (Array.isArray(node)) { for (const each of node) walk(each, look); return; }
    if (!node || typeof node !== 'object') return;
    if (typeof node.value === 'string') { out.push({ ...look, text: node.value }); return; }
    const next = node.type === 'em' ? { ...look, italic: true } : node.type === 'link' ? { ...look, href: node.href }
      : node.type === 'strong' ? { ...look, bold: true } : look;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'text' && typeof value === 'string') out.push({ ...next, text: value });
      else if (key !== 'attrs') walk(value, next);
    }
  };
  for (const block of blocks) { walk(block, {}); out.push({ text: '\n' }); }
  return out;
}

const bare = (text) => text.replace(/\s+/g, '');
const escape = (text) => text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

function look(all, words) {
  const text = all.map((leaf) => leaf.text).join(''), at = text.indexOf(words);
  assert.ok(at >= 0, `"${words}" is there`);
  let from = 0;
  return all.filter((leaf) => {
    const start = from;
    from += leaf.text.length;
    return start < at + words.length && from > at;
  });
}

test('pasted tables, lists and headings', { timeout: 300000 }, async (t) => {
  const { server, url } = await serve();
  t.after(() => server.close());
  const tab = await openEditor(t, 1440, 'light'), { evaluate } = tab, { press } = keyboard(tab);
  const T = (code) => evaluate(`window.trial.${code}`);
  await evaluate(`(async () => {
    window.BP_PAPER_EDITOR_NO_INJECT = true;
    const script = document.createElement('script');
    script.src = ${JSON.stringify(url)};
    await new Promise((done, fail) => { script.onload = done; script.onerror = fail; document.head.append(script); });
  })()`);
  await evaluate(`(${PAGE})(${JSON.stringify(ID)}, ${JSON.stringify(VOCABULARY)})`);
  const live = async () => (await T('el.recoverySnapshot()')).blocks;
  /** What was pasted or typed, what the page shows, and what Agility would save of it. */
  const report = async (given, blocks) => ({ given, page: await T('words()'), note: await T('note()'),
    saved: blocks.flatMap((block) => editorParagraphs(block)).map(cleanRuns).filter((runs) => runs.length) });
  assert.equal(SHARED.length, 18, 'the shared cases are all here');
  for (const [from, list] of /** @type {const} */ ([['shared', SHARED], ['own', OWN],
    ['signs', SIGNS]])) for (const c of list) {
    await t.test(`${from}: ${c.name}`, async (s) => {
      const place = PLACES[c.where];
      assert.ok(place, `a known place: ${c.where}`);
      await T(`mount('bp-paper-canvas', ${JSON.stringify(place.runs)})`);
      await T('el.focusSelection()');
      if (place.before) await T(`select(${place.at.join(', ')})`);
      await sleep(60);
      const start = await live();
      await T(`paste(${JSON.stringify(c.html)}, ${JSON.stringify(c.plain)})`);
      await sleep(600);
      const pasted = await live(), all = leaves(pasted), text = all.map((leaf) => leaf.text).join('');
      s.diagnostic(JSON.stringify(await report(c.plain, pasted)));
      assert.equal(bare(text), bare(place.before + c.words.join('') + place.after), 'none lost, none twice, in order');
      if (c.exact) assert.equal(text, `${c.plain}\n`, 'sign for sign, space for space');
      assert.match(text, new RegExp(c.words.map(escape).join('\\s+')), 'no two lines or cells run together');
      for (const mark of c.marks) for (const leaf of look(all, mark.words)) {
        assert.deepEqual([!!leaf.italic, leaf.href, !!leaf.bold], [!!mark.italic, mark.href, false], mark.words);
      }
      if (c.where === 'in italic link') for (const words of ['Read ', 'the guide']) for (const leaf of look(all, words))
        assert.deepEqual([leaf.italic, leaf.href], [true, LINKED.href], `"${words}" keeps its formatting`);
      assert.ok(await T('el.undo()'), 'there is one step to undo');
      assert.deepEqual(leaves(await live()), leaves(start), 'one undo removes the whole paste');
      assert.equal(await T(`el.can('undo')`), false, 'and nothing is left to undo');
      assert.ok(await T('el.redo()'));
      assert.deepEqual(leaves(await live()), all, 'redo brings all of it back');
    });
  }
  for (const [name, ...clipboard] of NOTHING) await t.test(`nothing to add: ${name}`, async (s) => {
    await T(`mount('bp-paper-canvas', [{ text: 'Old words' }])`);
    await T('el.focusSelection()');
    await sleep(60);
    const start = await live();
    await T(`paste(${clipboard.map((part) => JSON.stringify(part)).join(', ')})`);
    await sleep(600);
    const now = await live(), said = await report(name, now);
    s.diagnostic(JSON.stringify({ ...said, events: await T('events') }));
    assert.deepEqual([now, said.page], [start, ['Old words']]);
    assert.ok(said.note, 'the writer is told');
  });
  for (const { name, look: marks, from, to, want } of INTO) await t.test(`a word pasted into ${name}`, async (s) => {
    const runs = [{ text: 'Read ' }, { text: 'the guide', ...marks }, { text: ' first.' }];
    await T(`mount('bp-paper-canvas', ${JSON.stringify(runs)})`);
    await T('el.focusSelection()');
    await T(`select(${from}, ${to})`);
    await sleep(60);
    await T(`paste('', 'NEW')`);
    await sleep(600);
    const said = await report('NEW', await live());
    s.diagnostic(JSON.stringify({ ...said, html: await T('html()') }));
    assert.deepEqual(said.saved, [want]);
    assert.deepEqual(said.page, [want.map((run) => run.text).join('')]);
    assert.equal(await T(`el.querySelectorAll('.ProseMirror :is(a, em)').length`), 1, 'in one piece on the page');
  });
  for (const [lines, want] of LINES_PASTED) await t.test(`lines of plain text: ${JSON.stringify(lines)}`, async (s) => {
    await T(`mount('bp-paper-canvas', [{ text: '' }])`);
    await T('el.focusSelection()');
    await T(`paste('', ${JSON.stringify(lines)})`);
    await sleep(600);
    const said = await report(lines, await live());
    s.diagnostic(JSON.stringify(said));
    assert.deepEqual(said.saved.map((runs) => runs.map((run) => run.text).join('')), want);
  });
  // Known and meant: a dragged picture is not handled as a pasted one. Whether the writer is told is printed.
  await t.test('a picture file dragged in takes no words', async (s) => {
    await T(`mount('bp-paper-canvas', [{ text: 'Old words' }])`);
    await T('el.focusSelection()');
    await sleep(60);
    const start = await live();
    await T(`drop('image/png')`);
    await sleep(600);
    const now = await live(), said = await report('a dragged picture', now);
    s.diagnostic(JSON.stringify({ ...said, html: await T('html()'), events: await T('events') }));
    assert.deepEqual(leaves(now), leaves(start));
  });
  // The editor's own cases, not Agility's setup: a list where lists are allowed and bold is not, and bold's shortcut
  // reaching the editor.
  const some = { ...VOCABULARY, lists: ['bullet', 'number'] };
  await t.test('editor: list in three levels with bold, lists allowed, bold not', async (s) => {
    await T(`mount('bp-paper-canvas', [{ text: '' }], undefined, ${JSON.stringify(some)})`);
    await T('el.focusSelection()');
    const plain = 'Coat warm\nWool grey\nThin lined\nBoots';
    const html = '<ul><li>Coat <b>warm</b><ul><li><b>Wool</b> grey<ul><li>Thin <b>lined</b></li></ul></li></ul></li>'
      + '<li>Boots</li></ul>';
    await T(`paste(${JSON.stringify(html)}, ${JSON.stringify(plain)})`);
    await sleep(600);
    const blocks = await live(), all = leaves(blocks);
    const said = await report(plain, blocks);
    s.diagnostic(JSON.stringify({ ...said, blocks }));
    assert.ok(all.some((leaf) => leaf.text.trim()) || said.note, 'a paste that adds nothing says so');
    assert.equal(bare(all.map((leaf) => leaf.text).join('')), bare(plain), 'none lost, none twice, in order');
    assert.ok(!all.some((leaf) => leaf.bold), 'no bold');
    assert.equal(await T(`el.querySelector('.ProseMirror ul ul ul')?.innerText.trim()`), 'Thin lined', 'three levels');
  });
  const CTRL = 2, SHIFT = 8, KEPT = [{ text: 'The xylamp stands' }];
  /** Name, the end of the selection from 4, the letter, its modifiers, how often, then typed, and what is left. */
  const MARKS = /** @type {const} */ ([
    ['Mod+B at the caret', 4, 'b', CTRL, 1, 'xy', KEPT], ['Mod+B twice at the caret', 4, 'b', CTRL, 2, 'xy', KEPT],
    ['Mod+B on a selected word', 8, 'b', CTRL, 1, '', [{ text: 'The lamp stands' }]],
    ['Mod+B on a selected word', 8, 'b', CTRL, 1, 'xy', [{ text: 'The xy stands' }]],
    ['Mod+E at the caret', 4, 'e', CTRL, 1, 'xy', KEPT], ['Mod+U at the caret', 4, 'u', CTRL, 1, 'xy', KEPT],
    ['Mod+Shift+S at the caret', 4, 's', CTRL | SHIFT, 1, 'xy', KEPT],
    ['Mod+I at the caret', 4, 'i', CTRL, 1, 'xy', [{ text: 'The ' }, { italic: true, text: 'xy' },
      { text: 'lamp stands' }]]]);
  for (const [name, to, key, modifiers, times, typed, want] of MARKS) {
    await t.test(`editor: ${name}, then ${JSON.stringify(typed)}`, async (s) => {
      await T(`mount('bp-paper-canvas', [{ text: 'The lamp stands' }])`);
      await T('el.focusSelection()');
      await T(`select(4, ${to})`);
      await sleep(300);
      for (let i = 0; i < times; i++) await press(key, modifiers);
      for (const c of typed) await press(c);
      await sleep(600);
      const blocks = await live();
      s.diagnostic(JSON.stringify({ ...await report(typed, blocks), html: await T('html()') }));
      assert.deepEqual(leaves(blocks), [...want, { text: '\n' }], 'the words, and only allowed formatting');
      assert.deepEqual(await T('words()'), [want.map((leaf) => leaf.text).join('')]);
    });
  }
});
