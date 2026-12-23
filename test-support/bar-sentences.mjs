// The sentences of + Block, Publish request and Check page in the bar's place for words, for the list that is measured
// in the room there is (note-sentences.mjs). Each has a form that fits the line the bar keeps free.
import { NOTHING_TO_CHECK } from '../src/chrome/bar.js';
import { addedSaid } from '../src/chrome/palette-mount.js';
import { CLEAN, CLEAN_WITH_GAPS, surfacesHeadline, warningsOnWeb } from '../src/chrome/proof-headline.js';
import { LEADS } from '../src/chrome/publish-why.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { COMPOSITIONS } from '../src/core/block-template-catalog.js';
import { starterBlocks, starterStop } from '../src/core/starter-blocks.js';
import { wordsFor } from '../src/element/check-done.js';

/** Every kind of result Check page can have, as the bar says it and in little room. */
function results() {
  const list = Array(123).fill(0), kinds = [{ state: 'matches', differences: [] },
    { state: 'differs', differences: list }, { state: 'differs', differences: list, blocked: true },
    { state: '', differences: [] }];
  const heads = [CLEAN, CLEAN_WITH_GAPS, warningsOnWeb(12)].flatMap((web) => [[], list].flatMap((deadLinks) =>
    kinds.flatMap((email) => kinds.map((tui) => surfacesHeadline(web, { email, tui, deadLinks })))));
  return [...heads, 'Blocked', 'Couldn’t check', NOTHING_TO_CHECK].map((how) => wordsFor(how, list.length));
}

/** What Publish request says of a template's words and its link, in each way they can be left. */
export function starterStops() {
  const fields = [{ name: 'intro', title: 'What the harbour is like in winter', type: 'string' }], EXAMPLE =
    'https://example.com/';
  const words = { type: 'heading', heading: 'Write a heading', level: 2 }, plain = { type: 'paragraph', text: 'Hi.' };
  const long = 'Warm water from the harbour and the old engine that ran it';
  const link = { type: 'action', label: long, href: EXAMPLE }, both = { ...link, label: 'Name this link' };
  const bound = (/** @type {any} */ block, mode = 'text') => ({ ...block, binding: { field: 'intro', mode } });
  const nested = { type: 'list', items: [{ text: 'Bring', children: [{ type: 'list',
    items: ['Write the first point.'] }] }] };
  const many = Array(120).fill(words);
  /** @type {[any[], string?][]} */ const pages = [[[words]], [[words, plain]], [[words, words]], [many], [[link]],
    [[link, plain]], [[link, link]], [[...many, link]], [[link, words]], [[both]], [[both, plain]], [[both, both]],
    [[nested]], [[nested, plain]],
    [[bound({ type: 'form', title: 'Trail day', intro: 'Add form instructions.' })], 'Hi'],
    [[bound(words)], 'Write a heading'], [[bound(link, 'link')], EXAMPLE], [[bound(link), plain], 'Hi'],
    [[bound({ type: 'callout', tone: 'metric', title: '00%', text: 'Old' })], 'Visitors']];
  return pages.map(([blocks, intro]) => {
    const section = { type: 'section', id: 's', blocks: blocks.map((block, i) => ({ id: `b${i}`, ...block })) };
    return /** @type {NonNullable<ReturnType<typeof starterStop>>} */ (
      starterStop(starterBlocks({ section, fields, values: { intro } })));
  });
}

/** @param {import('../src/model/types.js').Section} page
 * @param {(text: string, keeps: RegExp, how?: import('../src/chrome/said-fit.js').Fewer) => void} add */
export function barSentences(page, add) {
  const ids = page.blocks.map(({ id }) => id);
  for (const { metadata: { title } } of COMPOSITIONS) for (const blockIds of [ids, ids.slice(0, 1)]) {
    const words = addedSaid(/** @type {any} */ ({ label: 'Inserted ' + title, blockIds, state: { section: page } }));
    add(words, new RegExp(`^Added ${title}[.:]`), { short: shortOf(words) });
  }
  for (const why of [...Object.keys(LEADS), 'Waiting for Check page', 'The editor is read-only',
    'Finish the current edit first', 'Fix the site styles first', 'Publish requests are unavailable']) {
    add(why.replace(/\.?$/, '.'), new RegExp('^' + why.replaceAll('.', '\\.')));
  }
  for (const { what, short } of starterStops()) add(what, /starter words|example/, { short });
  for (const [text, short] of results()) add(`${text}. The result is at the bottom of the page.`,
    /^(Check page (is done|couldn’t finish)|Checked\.|Nothing to check yet)/, { short });
}
