// Copy my edit includes nested blocks and fields.
import { boundField, displayBlock, noValueText } from '../model/bound-display.js';
import { codePieces } from '../model/rich-text.js';
import { goneText } from '../model/missing-field.js';
import { skipCopies, skipProjection } from './copy-places.js';
import { withoutPictures } from './without-pictures.js';

/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {{ fields?: any, values?: Record<string, any> }} Fields */

const list = (/** @type {string} */ words) => words.split(' ');
const LEAVE = new Set(list('id type binding marks tone priority size style intent align aspect fit crop lang emphasis '
  + 'layout spans scope kind variant mode anchor'));
/** In a document field's own data, a size or a kind is something the author wrote. */
const OWN_DATA = new Set(list('id type binding marks'));
/** Block settings are words in a plain row. */
const TECHNICAL = new Set(list('rev revision revisions version role rel class classname dir autocomplete inputmode '
  + 'pattern loading decoding'));
const technical = (/** @type {string} */ key) => TECHNICAL.has(key.toLowerCase());
const hidden = (/** @type {string} */ key) => key[0] === '_' || key === 'token' || key === 'secret';
/** Known fields as they are read. The others come after them. */
const ORDER = list('eyebrow title heading summary intro label text value content body slots runs inline blocks '
  + 'children items steps tabs columns head header rows cells questions media child alt caption attribution cite '
  + 'action submit src href');
const RUNS = new Set(list('text link em strong bold italic code underline strike s strikethrough'));
const BREAKS = new Set(list('hardBreak hard_break break')), LINKS = new Set(list('action button link'));
const MEDIA = new Set(list('media video embed'));
/** Where a run has its words, and what else it may hold and still be nothing but a run. */
const INSIDE = list('text value children content runs');
const RUN = new Set([...INSIDE, ...list('id type marks href attrs target')]);
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
const isRecord = (/** @type {any} */ value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
/** Nothing but formatted text, all the way in. Anything else is read as a block, so none of its words are lost.
 * @param {any} node @returns {boolean} */
const inline = (node) => Array.isArray(node) ? node.every(inline) : !isRecord(node) || BREAKS.has(node.type)
  || ((!node.type || RUNS.has(node.type)) && Object.keys(node).every((key) => RUN.has(key) || hidden(key)
    || technical(key)) && INSIDE.filter((key) => node[key] != null).length === 1
    && inline(node[INSIDE.find((key) => node[key] != null) ?? '']));
const isRun = (/** @type {any} */ node) => isRecord(node) && !('id' in node)
  && Boolean(node.type || Array.isArray(node.marks)) && inline(node);
const linkOf = (/** @type {any} */ node) => {
  const link = [node, ...Array.isArray(node.marks) ? node.marks : []].find((each) => each?.type === 'link');
  return link?.href ?? link?.attrs?.href;
};
const place = (/** @type {string} */ key) => ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length;

/** Reads values as lines of words. `pictures` are those it met that no text can hold. @param {Fields} page */
function reader({ fields, values }) {
  /** @type {Set<string>} */ const pictures = new Set();
  let inField = false;
  /** Whether this key of a node is a setting. @param {any} node @param {string} key */
  function leaves(node, key) {
    const data = inField && !('type' in node), link = LINKS.has(node.type) || 'href' in node;
    return hidden(key) || (data ? OWN_DATA : LEAVE).has(key) || (key === 'target' && link && node.type !== 'embed')
      || (technical(key)
        && list(data ? 'href src' : 'type href src label prompt question').some((each) => each in node));
  }
  const clean = (/** @type {unknown} */ text) => withoutPictures(String(text), pictures);
  // An address inside the page says nothing anywhere else.
  const address = (/** @type {unknown} */ href) =>
    typeof href === 'string' && href[0] !== '#' ? clean(href).trim() : '';
  const linked = (/** @type {string} */ words, /** @type {string} */ href) => {
    const end = words.trimEnd().length;
    return !href || words.trim() === href ? words : `${words.slice(0, end)} (${href})${words.slice(end)}`;
  };
  /** Runs, each with its address. @param {any} node @param {string} [href] @returns {[string, string][]} */
  function runs(node, href = '') {
    if (Array.isArray(node)) return node.flatMap((each) => runs(each, href));
    if (!isRecord(node)) return [[node === undefined || node === null ? '' : clean(node), href]];
    if (BREAKS.has(node.type)) return [['\n', href]];
    return runs(node[INSIDE.find((key) => node[key] != null) ?? ''], address(linkOf(node)) || href);
  }
  /** One line of formatted text. A link that is part in italic has its address once. @param {any} nodes */
  function line(nodes) {
    /** @type {[string, string][]} */ const links = [];
    for (const [text, href] of runs(nodes)) {
      const last = links.at(-1);
      if (last && last[1] === href) last[0] += text;
      else links.push([text, href]);
    }
    return links.map(([text, href]) => linked(text, href)).join('').trim();
  }
  /** @param {any} value @param {string} [key] @param {any} [was] @returns {string[]} */
  function lines(value, key = '', was) {
    if (typeof value === 'string') return [key === 'href' || key === 'src' ? address(value) : clean(value).trim()];
    if (typeof value === 'number') return ORDER.includes(key) ? [`${value}`] : [];
    if (isRun(value) || (Array.isArray(value) && ((key === 'runs' && inline(value)) || (value.some(isRun)
      && value.every((each) => typeof each !== 'object' || isRun(each)))))) return [line(value)];
    const block = key === 'blocks' || key === 'children';
    if (Array.isArray(value)) {
      const old = block && Array.isArray(was) && new Map(was.map(b => [b?.id, b]));
      return value.flatMap((each, i) => lines(each, key, old ? old.get(each?.id) : was?.[i]));
    }
    return isRecord(value) ? record(value, was, block) : [];
  }
  /** @param {any} stored @param {any} was @param {boolean} block @returns {string[]} */
  function record(stored, was, block) {
    const field = boundField(stored), node = { ...field ? displayBlock(stored, values, fields) : stored };
    if (field) {
      // Words that say a value is missing are nobody's.
      const none = [noValueText(field, fields), goneText(field)];
      const empty = Object.keys(node).filter((key) => none.includes(node[key]));
      for (const key of empty) node[key] = '';
      // The field's value is shown in place of these.
      delete node.child;
      if (node.type === 'embed') delete node.target;
      if (empty.length && MEDIA.has(node.type)) for (const key of list('src alt poster')) delete node[key];
      if (isRecord(node.slots)) node.slots = { ...node.slots, body: undefined };
      if (LINKS.has(node.type) && node.binding.mode === 'text') delete node.label;
      skipProjection(node);
    }
    if (block && !inField && !field && node.type === 'code') {
      const code = codePieces(node);
      if (code) return [clean(code)];
      if (code === '') {
        delete node.text;
        delete node.content;
      }
    }
    if (!inField && block) skipCopies(node, field ? undefined : was);
    node.href ??= linkOf(node);
    if (isRecord(node.attrs)) node.attrs = { ...node.attrs, href: undefined };
    const words = typeof node.href === 'string'
      && ['label', 'text', 'title'].find((key) => typeof node[key] === 'string' && node[key].trim());
    if (words) {
      node[words] = linked(node[words], address(node.href));
      delete node.href;
    }
    // A name that is shown only when these say nothing.
    const shown = node.type === 'heading' ? node.heading ?? node.text ?? node.content
      : node.type === 'figure' || node.type === 'image' ? node.caption ?? node.text : undefined;
    const named = shown != null ? ['label', 'name'] : 'type' in node || 'label' in node ? ['name'] : [];
    const take = (/** @type {string[]} */ keys) =>
      keys.flatMap(key => lines(node[key], key, was?.[key])).filter(Boolean);
    const all = take(Object.keys(node).filter((key) => !leaves(stored, key) && !named.includes(key))
      .sort((a, b) => place(a) - place(b)));
    return field || all.length ? all : take(named);
  }
  /** @param {any} value @param {boolean} [data] @param {any} [was] */
  function words(value, data = false, was) {
    inField = data;
    if (typeof value === 'boolean') return `${value}`;
    return lines(value, data ? 'value' : 'blocks', was).filter(Boolean).join('\n');
  }
  return { pictures, words };
}

/** The one changed block, else the whole page.
 * @param {Section | null} page @param {Section} [saved] @param {ReturnType<typeof reader>} [read] */
export function unsavedText(page, saved, read = reader({})) {
  const before = new Map(saved?.blocks.map((block) => [block.id, block]));
  const blocks = page?.blocks ?? [];
  const changed = blocks.filter((block) => !same(before.get(block.id), block));
  const copy = (/** @type {any} */ block) => read.words(block, false, page?.id === saved?.id && before.get(block.id));
  const one = changed.length === 1 && copy(changed[0]);
  return one || blocks.map(copy).filter(Boolean).join('\n\n');
}

/** @param {Fields} page */
function fieldsOf({ fields, values }) {
  /** @type {Map<string, { title: string, value: unknown }>} */ const all = new Map();
  const listed = new Map((/** @type {any[]} */ (fields ?? [])).filter(({ name }) => name?.[0] !== '_')
    .map((field) => [field.name, field.title || field.name]));
  const at = (/** @type {string} */ path) =>
    path.split('.').reduce((value, key) => value?.[key], /** @type {any} */ (values));
  for (const [path, title] of listed) all.set(path, { title, value: at(path) });
  const walk = (/** @type {any} */ value, /** @type {string} */ path) => {
    if (listed.has(path)) return;
    // Formatted words and a picture are one value. Anything else that holds more is a group of fields.
    if (!isRecord(value) || (path && list('type blocks runs src').some((key) => key in value)))
      all.set(path, { title: path, value });
    else for (const key of Object.keys(value)) if (!hidden(key)) walk(value[key], path ? `${path}.${key}` : key);
  };
  walk(values ?? {}, '');
  return all;
}

/** What isn't applied, by name. A picture has no words. @param {Fields} now
 * @param {import('./lost-words.js').Typed[]} typed */
export const notApplied = (now, typed, read = reader(now)) =>
  typed.map(({ at, words }) => [at, read.words(words)]).filter(([, words]) => words);

/** All of it: the page's words, each changed field after its title, and last what isn't applied, by name. `picture`:
 * one was chosen from the computer, which no text can hold. @param {Fields & { section: Section | null }} now
 * @param {Draft} [saved] @param {import('./lost-words.js').Typed[]} [typed] */
export function unsavedWords(now, saved, typed = []) {
  const read = reader(now), was = fieldsOf(saved ?? {}), before = reader(saved ?? {});
  const changed = [...fieldsOf(now)].filter(([path, field]) => !same(field, was.get(path)));
  const fields = changed.flatMap(([path, { title, value }]) => {
    const words = read.words(value, true);
    return words || title !== was.get(path)?.title ? [`${title}: ${words}`.trim()] : [];
  });
  const own = notApplied(now, typed, read);
  const text = !(changed.length || own.length) || !same(now.section, saved?.section)
    ? unsavedText(now.section, saved?.section, read) : '';
  // A picture that was there before is not a part of the edit.
  for (const part of [saved?.section?.blocks, saved?.values]) before.words(part, true);
  const last = own.length && `Not applied:\n${own.map((each) => each.join(': ')).join('\n')}`;
  return { text: [text, fields.join('\n'), last].filter(Boolean).join('\n\n'),
    picture: [...read.pictures].some((picture) => !before.pictures.has(picture)) };
}
