// Pasted tables, lists and headings keep every word, in real Chrome against the pinned editor bytes. The first cases
// (test-support/paste-cases.json) are shared with the editor's own tests; OWN adds Agility's. Nothing here is expected
// to fail or skipped: until the editor keeps a pasted table's words, this job is red and says which cases lose them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keyboard, openEditor } from '../test-support/dev-editor-tab.mjs';
import { cleanRuns, editorParagraphs } from '../src/model/editor-runs.js';
import { ID, serve, VOCABULARY } from './paper-editor-trial.mjs';
import { PAGE } from './paper-editor-trial-page.mjs';

const SHARED = JSON.parse(readFileSync(new URL('../test-support/paste-cases.json', import.meta.url), 'utf8')).cases;
const ROW = '<table><tr><td>North</td><td>12 rooms</td></tr><tr><td>South</td><td>9 rooms</td></tr></table>';
const ROWS = ['North', '12 rooms', 'South', '9 rooms'], TABS = 'North\t12 rooms\nSouth\t9 rooms';
const LIST = '<h2>Pack</h2><ul><li>Coat<ul><li>Wool</li></ul></li><li>Boots</li></ul>';
const PACK = ['Pack', 'Coat', 'Wool', 'Boots'], LINES = 'Pack\nCoat\nWool\nBoots';
const own = (name, where, html, plain, words, marks = []) => ({ name, where, html, plain, words, marks });
const OWN = [
  own('plain text only, in the middle of a sentence', 'middle', '', TABS, ROWS),
  own('plain text only, over selected words', 'over selection', '', TABS, ROWS),
  own('heading and nested list', 'alone', LIST, LINES, PACK),
  own('heading and nested list, in the middle of a sentence', 'middle', LIST, LINES, PACK),
  own('heading and nested list, over selected words', 'over selection', LIST, LINES, PACK),
  own('numbered list with italic, a link and bold', 'alone',
    '<ol><li><em>Quiet</em> room</li><li><a href="https://example.org/plan">The plan</a></li><li><b>Loud</b></li></ol>',
    'Quiet room\nThe plan\nLoud', ['Quiet room', 'The plan', 'Loud'], [{ words: 'Quiet', italic: true },
      { words: 'The plan', href: 'https://example.org/plan' }, { words: 'Loud', plain: true }]),
  own('two tables with a list between', 'alone', ROW + '<ul><li>Coat</li></ul><table><tr><td>East</td></tr></table>',
    TABS + '\nCoat\nEast', [...ROWS, 'Coat', 'East']),
  own('quote, code and picture in cells', 'alone', '<table><tr><td><blockquote>Said</blockquote></td><td><pre><code>'
    + 'let a = 1</code></pre></td><td><img src="https://example.org/a.png" alt="">Seen</td></tr></table>',
  'Said\tlet a = 1\tSeen', ['Said', 'let a = 1', 'Seen']),
  own('desktop spreadsheet', 'alone', '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style>'
    + '.xl65{font-style:italic}</style></head><body><!--StartFragment--><table><col width=64><tr>'
    + '<td class=xl65>Tea</td>'
    + '<td align=right>4,50</td></tr><tr><td>Cake</td><td></td></tr></table><!--EndFragment--></body></html>',
  'Tea\t4,50\nCake\t', ['Tea', '4,50', 'Cake']),
];

/** Plain text with Markdown signs: a sign is a character the writer copied. The marked ones wait for Barkpark. */
const WAITS = 'waits for Barkpark', SIGNS = /** @type {const} */ ([['- [ ] task', WAITS], ['# head', WAITS],
  ['1. first', WAITS], ['*word*', WAITS], ['a_b_c', ''], ['> said', WAITS], ['```', ''], ['```\nlet a\n```', WAITS],
  ['Intro\n- [ ] task\n# head\n1. first\n*word*\na_b_c\n> said\n```\nlet a\n```', WAITS]])
  .map(([text, waits]) => own(`${JSON.stringify(text)}${waits && `, ${waits}`}`, 'alone', '', text, text.split('\n'),
    text.includes('\n') ? [] : [{ words: text }]));
/** Pastes with no words to add: the page stays as it was, and the writer is told. Name, HTML, plain text, file. */
const PNG = 'image/png', PICTURE = '<img src="https://example.org/a.png" alt="A">';
const NOTHING = [[`a picture file alone, ${WAITS}`, '', '', PNG], ['a picture file and its HTML', PICTURE, '', PNG],
  ['a picture by its address', PICTURE, '', ''], ['cells and a picture file', ROW, TABS, PNG],
  ['a rule', '<hr>', '', ''], ['empty cells', '<table><tr><td></td><td></td></tr></table>', '\t', ''],
  ['another kind of file', '', '', 'application/pdf']];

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
    saved: blocks.flatMap(editorParagraphs).map(cleanRuns).filter((runs) => runs.length) });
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
  // The editor's own cases, not Agility's setup: a list where lists are allowed and bold is not, and bold's shortcut
  // reaching the editor.
  const some = { ...VOCABULARY, lists: ['bullet', 'number'] };
  await t.test('editor: list in three levels with bold, lists allowed, bold not, ' + WAITS, async (s) => {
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
  });
  for (const [name, to, want] of /** @type {const} */ ([[`at the caret, ${WAITS}`, 4, 'The xylamp stands'],
    ['on a selected word', 8, 'The xy stands']])) await t.test(`editor: Mod+B ${name}, then typing`, async (s) => {
    await T(`mount('bp-paper-canvas', [{ text: 'The lamp stands' }])`);
    await T('el.focusSelection()');
    await T(`select(4, ${to})`);
    await sleep(300);
    await press('b', 2);
    for (const c of 'xy') await press(c);
    await sleep(600);
    const blocks = await live();
    s.diagnostic(JSON.stringify({ ...await report('Mod+B, xy', blocks), html: await T('html()'), blocks }));
    assert.deepEqual(leaves(blocks), [{ text: want }, { text: '\n' }], 'the words, and no bold');
    assert.deepEqual(await T('words()'), [want]);
  });
});
