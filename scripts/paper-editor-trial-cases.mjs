// What paper-editor-trial-tables.mjs pastes. A case with WAITS in its name fails until the editor is changed.
import { readFileSync } from 'node:fs';

export const SHARED = JSON.parse(
  readFileSync(new URL('../test-support/paste-cases.json', import.meta.url), 'utf8')).cases;
const ROW = '<table><tr><td>North</td><td>12 rooms</td></tr><tr><td>South</td><td>9 rooms</td></tr></table>';
const ROWS = ['North', '12 rooms', 'South', '9 rooms'], TABS = 'North\t12 rooms\nSouth\t9 rooms';
const LIST = '<h2>Pack</h2><ul><li>Coat<ul><li>Wool</li></ul></li><li>Boots</li></ul>';
const PACK = ['Pack', 'Coat', 'Wool', 'Boots'], LINES = 'Pack\nCoat\nWool\nBoots';
const own = (name, where, html, plain, words, marks = []) => ({ name, where, html, plain, words, marks });
export const OWN = [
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

/** Plain text with Markdown signs: a sign is a character the writer copied, and so is a space. */
export const SIGNS = ['- [ ] task', '# head', '1. first', '*word*', 'a_b_c', 'A. Hansen wrote', '> said', '```',
  '```\nlet a\n```', 'two  spaces\n  and an indent',
  'Intro\n- [ ] task\n# head\n1. first\n*word*\na_b_c\n> said\n```\nlet a\n```']
  .map((text) => ({ ...own(JSON.stringify(text), 'alone', '', text, text.split('\n'),
    text.includes('\n') ? [] : [{ words: text }]), exact: true }));
/** Pastes with no words to add: the page stays as it was, and the writer is told. Name, HTML, plain text, file. */
const PNG = 'image/png', PICTURE = '<img src="https://example.org/a.png" alt="A">';
export const NOTHING = [
  ['a picture file alone', '', '', PNG], ['a picture file and its HTML', PICTURE, '', PNG],
  ['a picture by its address', PICTURE, '', ''], ['cells and a picture file', ROW, TABS, PNG],
  ['a rule', '<hr>', '', ''], ['empty cells', '<table><tr><td></td><td></td></tr></table>', '\t', ''],
  ['another kind of file', '', '', 'application/pdf']];

/** One plain word pasted into "Read the guide first.", where "the guide" is a link or italic. It takes the formatting
 * around it, as in the editor's file 2fec77a7. Name, formatting, selection, the runs saved. */
const WAITS = 'waits for Barkpark', LINK = { href: 'https://example.org/guide' }, ITALIC = { italic: true };
const into = (name, look, from, to, middle) => ({ name, look, from, to,
  want: [{ text: 'Read ' }, ...middle, { text: ' first.' }] });
export const INTO = [
  into('the start of a link', LINK, 5, 5, [{ text: 'NEW' }, { text: 'the guide', ...LINK }]),
  into(`the middle of a link, ${WAITS}`, LINK, 9, 9, [{ text: 'the NEWguide', ...LINK }]),
  into('the end of a link', LINK, 14, 14, [{ text: 'the guide', ...LINK }, { text: 'NEW' }]),
  into('the first word of a link, selected', LINK, 5, 8, [{ text: 'NEW' }, { text: ' guide', ...LINK }]),
  into(`a selected part inside a link, ${WAITS}`, LINK, 9, 12, [{ text: 'the NEWde', ...LINK }]),
  into('the start of italic', ITALIC, 5, 5, [{ text: 'NEW' }, { text: 'the guide', ...ITALIC }]),
  into(`the middle of italic, ${WAITS}`, ITALIC, 9, 9, [{ text: 'the NEWguide', ...ITALIC }]),
  into(`the end of italic, ${WAITS}`, ITALIC, 14, 14, [{ text: 'the guideNEW', ...ITALIC }]),
].map((c) => ({ ...c, want: c.want.reduce((runs, run) => {
  const last = runs.at(-1);
  if (last && last.href === run.href && last.italic === run.italic) last.text += run.text;
  else runs.push({ ...run });
  return runs;
}, /** @type {{ text: string, href?: string, italic?: boolean }[]} */ ([])) }));
/** Lines of plain text, and the paragraphs they become today. Barkpark is asked for a line break at a single line end.
 * This only makes sure that a change is noticed. */
export const LINES_TODAY = /** @type {const} */ ([['one\ntwo', ['one', 'two']], ['one\n\ntwo', ['one', 'two']],
  ['one\n\n\ntwo\nthree', ['one', 'two', 'three']]]);
