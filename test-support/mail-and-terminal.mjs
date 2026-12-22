// What Email, its text part, Terminal and the export give for one block, and the name their messages have for it, as a
// short hash each. mail-and-terminal.json
// holds the hashes from the code before old types got their words on Web; `node test-support/mail-and-terminal.mjs`
// prints them anew. Used by old-types-untouched.test.mjs.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { argv } from 'node:process';
import { fileURLToPath } from 'node:url';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { project } from '../src/chrome/tui-project.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { blockName } from '../src/model/block-name.js';
import { readerState } from '../src/model/bound-display.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderTuiFrame } from '../src/ops/tui-render.js';
import { EXAMPLES, INVENTED, pageOf } from './old-types.mjs';
import { NESTED, ORDINARY } from './ordinary-blocks.mjs';

const text = (/** @type {string} */ value) => [{ type: 'text', value }], odd = { type: 'x-odd', text: 'Odd words' };
const bound = { binding: { field: 'lead', fallback: 'Fallback' } };
const link = { type: 'link', href: 'https://example.com/' };
/** Blocks where the readers Web shares with Email and Terminal could tell. @type {Record<string, [any, object?]>} */
const EDGES = {
  'an unknown part in a line': [{ type: 'paragraph', content: [...text('Kept '), odd] }],
  'an unknown part in a link': [{ type: 'paragraph', text: [{ ...link, children: [odd] }] }],
  'an unknown part in a heading': [{ type: 'heading', text: { blocks: [odd] } }],
  'an unknown item in cards': [{ type: 'cards', items: [{ title: 'Kept', text: [odd] }, odd] }],
  'an unknown item in a list': [{ type: 'list', items: ['Kept', { text: [odd] }, odd] }],
  'an unknown block in a callout': [{ type: 'callout', title: 'Kept', slots: { body: [odd] } }],
  'an older type by its title': [{ type: 'stat', title: 'A title', value: 3 }],
  'a film by its title': [{ type: 'video', title: 'A film', caption: 'A caption', src: 'https://example.com/a.mp4' }],
  'a sound': [{ type: 'audio', alt: 'A voice', caption: 'A caption' }],
  'a table by its title': [{ type: 'table', title: 'A title', caption: 'A caption', rows: [['One']] }],
  ...Object.fromEntries([['words', 'Live words'], ['nothing', undefined], ['0', 0], ['no', false], ['empty', ''],
    ['rich words', { blocks: [{ type: 'paragraph', content: text('Live words') }] }]].flatMap(([what, lead]) =>
    ['paragraph', 'heading', 'quote', 'cards', 'ingress', 'hero', 'form'].flatMap((type) => {
      const block = { type, text: 'Old words', heading: 'Old words', items: [{ title: 'Old words' }], ...bound };
      return [[`a ${type} filled with ${what}`, [block, { lead }]],
        [`a ${type} in a column, filled with ${what}`, [{ type: 'columns', columns: [[block]] }, { lead }]],
        [`a ${type} in a list, filled with ${what}`, [{ type: 'list', items: [{ text: 'One', children: [block] }] },
          { lead }]]];
    }))),
};
/** Every block looked at, with its document's values. @type {Record<string, [any, object?]>} */
export const BLOCKS = { ...EDGES, ...Object.fromEntries([...Object.entries(EXAMPLES), ...Object.entries(INVENTED)]
  .map(([name, { block }]) => [`the example ${name}`, [block]])),
...Object.fromEntries(Object.entries({ ...ORDINARY, ...NESTED }).map(([name, block]) => [name, [block]])) };

/** @param {[any, object?]} given @returns {Record<string, () => unknown>} */
const routes = ([block, values = {}]) => {
  const page = pageOf(block, values), [section] = page.sections;
  const state = () => readerState(/** @type {any} */ (section), page.fields, page.values);
  return {
    names: () => section.blocks.map((/** @type {any} */ each) => blockName(each, page.values, page.fields)),
    email: () => { const { section: shown, context, gaps } = state();
      return inspectSection(shown, context, /** @type {any[]} */ (shown.blocks), gaps); },
    'email, text part': () => [renderMailPlainText({ blocks: section.blocks, values: page.values }),
      renderMailPlainText({ sections: [section], values: page.values })],
    terminal: () => renderTuiFrame(project(/** @type {any} */ (state().section), {}, []).panes, { cols: 80 }),
    export: () => buildSurfaceExport(section, /** @type {any} */ ({ doc: page.values,
      schema: { type: 'page', fields: page.fields }, emailTheme: { ink: [20, 20, 20], paper: [255, 255, 255] } })),
  };
};
/** The words themselves, or what stopped them. @param {() => unknown} draw */
export const outputOf = (draw) => {
  try { return JSON.stringify(draw()); } catch (error) { return `stopped: ${error.message}`; }
};
/** Each route's hashes, eight digits for each of BLOCKS in turn. @returns {Record<string, string>} */
export function hashesNow() {
  /** @type {Record<string, string>} */ const out = {};
  for (const given of Object.values(BLOCKS)) {
    for (const [route, draw] of Object.entries(routes(given))) {
      out[route] = (out[route] ?? '') + createHash('sha256').update(outputOf(draw)).digest('hex').slice(0, 8);
    }
  }
  return out;
}
/** @returns {Record<string, string>} */
export const hashesBefore = () => Object.fromEntries(Object.entries(JSON.parse(readFileSync(
  new URL('./mail-and-terminal.json', import.meta.url), 'utf8'))).map(([route, rows]) => [route, rows.join('')]));

if (argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(hashesNow()).map(([route, all]) =>
    [route, all.match(/.{1,96}/g)])), null, 1));
}
