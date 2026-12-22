// What a publish changes for readers. Both pages are drawn as readers get them (drawn-page.js), and the list says what
// is different in the drawings. So a word that readers don't get can't be in it. What is stored and gives readers
// nothing new is one line at the end. A few settings that a site reads beside the page have rows of their own.
import { typeName } from '../model/block-type-name.js';
import { getTypeContract } from '../model/type-contracts.js';
import { shortLabel, withoutStop } from '../model/short-label.js';
import { isRecord } from './barkpark-published.js';
import { drawnPage, rowsTaken, SCREENS } from './drawn-page.js';
import { givesNothingNew } from './publish-unseen.js';

/** @typedef {import('./barkpark-published.js').Version} Version */
/** @typedef {import('./drawn-page.js').DrawnBlock} DrawnBlock */
/** @typedef {import('./drawn-page.js').DrawnSection} DrawnSection */
/** `what` names it. `from` and `to` are the words readers get now and after, '' for none. `note` says what else is
 * different. `unseen` is the last line, when there is one: something is stored that readers don't get. `block` is one
 * on the canvas, in the first section.
 * @typedef {{ kind: 'added' | 'removed' | 'changed' | 'moved' | 'unseen', what: string, from: string, to: string,
 *   note?: string, block?: string }} Change */

export const UNSEEN = 'Something else in the page changed that readers don’t see.';
const LOOK = 'It looks different.', CROP = 'Another part of its picture is shown', PLACE = 'It has a new place or size';
const WORDLESS = 'It has no words.';
const ON = /** @type {Record<string, string>} */ ({ wide: ' on wide screens', compact: ' on small screens' });
/** The settings with a row of their own: where they are, and what an author calls them. */
export const SETTINGS = /** @type {[string[], string][]} */ ([
  [['slug'], 'The page’s web address'], [['slug', 'current'], 'The page’s web address'],
  [['description'], 'The page’s description'],
  [['seo', 'title'], 'The title in search results'], [['seo', 'metaTitle'], 'The title in search results'],
  [['seo', 'description'], 'The description in search results'],
  [['seo', 'metaDescription'], 'The description in search results']]);

const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
/** Sentences that hold on some screens. @param {string} said @param {string[]} screens */
const on = (said, screens) => screens.length
  ? `${said}${screens.length === SCREENS.length ? '' : ON[screens[0]]}.` : '';

/** How many there were and are says whether one is new, gone or another. @param {string[]} a @param {string[]} b
 * @param {string} thing */
function swapped(a, b, thing) {
  if (same(a, b)) return '';
  if (a.length === b.length) return `It has another ${thing}.`;
  return b.length > a.length ? `It has a new ${thing}.` : `A ${thing} in it is gone.`;
}

/** The blocks on both pages with a new place or size, and on which screens. Another block's place says nothing about
 * one that stays where it is. @param {DrawnSection} a @param {DrawnSection} b @param {string[]} kept
 * @returns {Map<string, string[]>} */
function placed(a, b, kept) {
  /** @type {Map<string, string[]>} */ const out = new Map();
  for (const screen of SCREENS) {
    const [was, is] = [a, b].map(({ blocks }) => rowsTaken(blocks, screen, kept));
    const [old, now] = [a, b].map(({ blocks }) => (/** @type {string} */ id) => blocks.get(id)?.at[screen]);
    const moved = kept.filter((id) => was.get(id) !== is.get(id) || old(id)?.cols !== now(id)?.cols
      || old(id)?.depth !== now(id)?.depth);
    const own = moved.filter((id) => !same({ ...old(id), crop: '' }, { ...now(id), crop: '' }));
    for (const id of own.length ? own : moved) out.set(id, [...(out.get(id) ?? []), screen]);
  }
  return out;
}

/** Everything that differs between what readers have (`before`, null when they can't see the page) and what they would
 * get. Empty only when the two are stored the same. Null when the page can't be drawn, so nobody can say.
 * @param {Version | null} before @param {Version} after @returns {Change[] | null} */
export function publishChanges(before, after) {
  const now = drawnPage(after), was = before ? drawnPage(before) : new Map();
  if (!now) return null;
  /** @type {Change[]} */ const out = [];
  /** @param {Change['kind']} kind @param {string} what @param {Partial<Change>} [more] */
  const put = (kind, what, { from = '', to = '', note, block } = {}) => void out.push({ kind, what, from, to,
    ...(note ? { note } : {}), ...(block === undefined ? {} : { block }) });

  const titles = [before?.title ?? '', after.title ?? ''];
  if (titles[0] !== titles[1]) setting('The page’s title', titles[0], titles[1]);
  if (!was) put('changed', 'The page that readers have now', { note: 'Agility can’t draw it, so it can’t be compared. '
    + 'Everything they will get is listed.' });
  sections(was ?? new Map(), now);
  for (const [path, what] of SETTINGS) {
    const [from, to] = [before, after].map((version) => settingAt(version, path));
    if (from !== to) setting(what, from, to);
  }
  if (givesNothingNew(before, after, out.length > 0)) put('unseen', UNSEEN);
  return out;

  /** @param {string} what @param {string} from @param {string} to */
  function setting(what, from, to) { put(!from ? 'added' : !to ? 'removed' : 'changed', what, { from, to }); }

  /** @param {Map<string, DrawnSection>} a @param {Map<string, DrawnSection>} b */
  function sections(a, b) {
    const ids = [...b.keys()], old = [...a.keys()];
    const nameOf = (/** @type {string} */ id) => `Section ${(b.has(id) ? ids : old).indexOf(id) + 1}`;
    const all = (/** @type {DrawnSection} */ { blocks, words }) => [words, ...[...blocks.values()]
      .map((block) => block.words)].filter(Boolean).join('\n');
    ids.forEach((id, i) => {
      const from = a.get(id), to = /** @type {DrawnSection} */ (b.get(id));
      if (from) section(nameOf(id), i === 0, from, to);
      else if (to.blocks.size || to.words) put('added', nameOf(id), { to: all(to), note: all(to) ? '' : WORDLESS });
    });
    for (const id of old.filter((one) => !b.has(one))) {
      const gone = /** @type {DrawnSection} */ (a.get(id));
      put('removed', nameOf(id), { from: all(gone), note: all(gone) ? '' : WORDLESS });
    }
    if (reordered(old, ids)) put('moved', 'The order of the sections');
  }
  /** @param {string} name @param {boolean} first @param {DrawnSection} a @param {DrawnSection} b */
  function section(name, first, a, b) {
    const ids = [...b.blocks.keys()], old = [...a.blocks.keys()], kept = ids.filter((id) => a.blocks.has(id));
    const where = first ? '' : ` in ${name.toLowerCase()}`;
    const places = placed(a, b, kept);
    for (const id of ids) {
      const from = a.blocks.get(id), to = /** @type {DrawnBlock} */ (b.blocks.get(id));
      const what = blockLabel(id, to.words, after) + where, block = first ? id : undefined;
      if (!from) put('added', what, { to: to.words, note: to.words ? '' : WORDLESS, block });
      else {
        const note = difference(from, to, places.get(id) ?? []);
        if (from.words !== to.words) put('changed', what, { from: from.words, to: to.words, note, block });
        else if (note) put('changed', what, { note, block });
      }
    }
    for (const id of old.filter((one) => !b.blocks.has(one))) {
      const { words } = /** @type {DrawnBlock} */ (a.blocks.get(id));
      put('removed', blockLabel(id, words, before) + where, { from: words, note: words ? '' : WORDLESS });
    }
    if (reordered(old, ids)) put('moved', `The order of the blocks in ${name.toLowerCase()}`);
    if (a.words !== b.words) put('changed', name, { from: a.words, to: b.words });
    // One that is empty is drawn as a message, which the blocks that came or went say already.
    else if (a.look !== b.look && ids.length && old.length) put('changed', name, { note: LOOK });
  }
}

/** @param {string[]} old @param {string[]} ids */
const reordered = (old, ids) => !same(old.filter((id) => ids.includes(id)), ids.filter((id) => old.includes(id)));

/** What is different in a block, apart from its words. @param {DrawnBlock} a @param {DrawnBlock} b
 * @param {string[]} moved */
function difference(a, b, moved) {
  const picture = swapped(a.pictures, b.pictures, 'picture'), link = swapped(a.links, b.links, 'link');
  const counted = a.pictures.length === b.pictures.length && a.links.length === b.links.length;
  const cut = picture ? [] : SCREENS.filter((screen) => a.at[screen]?.crop !== b.at[screen]?.crop);
  // With other words the markup differs too, so only the same words can tell that it looks different.
  const look = a.words === b.words && a.look !== b.look && counted && (a.plain !== b.plain || !(picture || link));
  return [picture, link, look ? LOOK : '', b.pictures.length ? on(CROP, cut) : '', on(PLACE, moved)].filter(Boolean)
    .join(' ');
}

/** A block by its kind and the first of its own words. @param {string} id @param {string} words
 * @param {Version | null} version */
function blockLabel(id, words, version) {
  const all = /** @type {any[]} */ (version?.content.sections ?? []).flatMap(({ blocks }) => blocks);
  const type = all.find((block) => block.id === id)?.type;
  const kind = getTypeContract(type) ? typeName(type) : 'Block';
  const name = withoutStop(shortLabel(words.split('\n')[0]).trim());
  return name ? `${kind} “${name}”` : kind;
}

/** A setting's words, '' for none or for one that isn't plain words. @param {Version | null} version
 * @param {string[]} path */
export function settingAt(version, path) {
  /** @type {any} */ let value = version?.content;
  for (const key of path) value = isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  return typeof value === 'string' ? value : '';
}
