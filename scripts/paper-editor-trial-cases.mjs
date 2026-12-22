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

/** Plain text with Markdown signs: a sign is a character the writer copied. The marked ones wait for Barkpark. */
const WAITS = 'waits for Barkpark';
export const SIGNS = /** @type {const} */ ([['- [ ] task', WAITS], ['# head', WAITS],
  ['1. first', WAITS], ['*word*', WAITS], ['a_b_c', ''], ['> said', WAITS], ['```', ''], ['```\nlet a\n```', WAITS],
  ['Intro\n- [ ] task\n# head\n1. first\n*word*\na_b_c\n> said\n```\nlet a\n```', WAITS]])
  .map(([text, waits]) => own(`${JSON.stringify(text)}${waits && `, ${waits}`}`, 'alone', '', text, text.split('\n'),
    text.includes('\n') ? [] : [{ words: text }]));
/** Pastes with no words to add: the page stays as it was, and the writer is told. Name, HTML, plain text, file. */
const PNG = 'image/png', PICTURE = '<img src="https://example.org/a.png" alt="A">';
export const NOTHING = [
  [`a picture file alone, ${WAITS}`, '', '', PNG], ['a picture file and its HTML', PICTURE, '', PNG],
  ['a picture by its address', PICTURE, '', ''], ['cells and a picture file', ROW, TABS, PNG],
  ['a rule', '<hr>', '', ''], ['empty cells', '<table><tr><td></td><td></td></tr></table>', '\t', ''],
  ['another kind of file', '', '', 'application/pdf']];
