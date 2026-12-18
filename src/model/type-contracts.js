// The type contracts for the 30 block types Agility reads (M5). A contract declares a type's semantic role, the field
// paths it keeps, the binding modes it carries and the types it suggests turning into. Turn-into ops, their inverse and
// the loss ledgers (loss-ledger.js) all read this catalog. The eight turn-into palette types keep their M1 fields.
//
// Every built-in is taken at module load and called through Reflect.apply, so a page that replaces Object.hasOwn,
// Object.getOwnPropertyDescriptor or Reflect.apply, or plants getters on Object.prototype or Array.prototype, changes
// no contract and runs none of its code. A lookup reads one own data field of the frozen catalog and nothing else.

const apply = Reflect.apply;
const freeze = Object.freeze, hasOwn = Object.hasOwn, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty;

/** `value`, frozen by the Object.freeze taken at load. @template T @param {T} value @returns {Readonly<T>} */
const frozen = (value) => /** @type {Readonly<T>} */ (apply(freeze, undefined, [value]));

/** @typedef {import('./block-roles.js').BlockRole} BlockRole */
/** @typedef {'text' | 'rich' | 'media' | 'link' | 'value'} BindingMode */
/** @typedef {Readonly<{ type: string, role: BlockRole, fields: readonly string[],
 *   bindingModes: readonly BindingMode[], targets: readonly string[] }>} TypeContract */

/**
 * @param {string} type @param {BlockRole} role @param {string[]} fields @param {BindingMode[]} bindingModes
 * @param {string[]} targets
 * @returns {[string, TypeContract]}
 */
function contract(type, role, fields, bindingModes, targets) {
  return [type, frozen({
    type, role, fields: frozen(fields), bindingModes: frozen(bindingModes), targets: frozen(targets),
  })];
}

const SLOTS = ['slots.title', 'slots.body', 'slots.media', 'slots.action'];

/** A frozen table of `entries`, in their order. Each field is defined from a descriptor with no prototype, so a
 * getter planted on Object.prototype or Array.prototype neither turns it into an accessor nor runs.
 * @param {[string, TypeContract][]} entries @returns {Readonly<Record<string, TypeContract>>} */
function catalog(entries) {
  /** @type {Record<string, TypeContract>} */ const table = {};
  for (let at = 0; at < entries.length; at += 1) {
    const entry = entries[at];
    apply(define, undefined, [table, entry[0],
      { __proto__: null, value: entry[1], writable: true, enumerable: true, configurable: true }]);
  }
  return frozen(table);
}

/** Sorted by type. Slot fields use dotted paths. A divider carries no content, so it declares no field or target. */
export const TYPE_CONTRACTS = catalog([
  contract('action', 'action', ['href', 'label', 'priority', 'size', 'style'], ['link'], ['button', 'link']),
  contract('button', 'action', ['href', 'label', 'priority', 'size', 'style', 'disabled'], ['link'],
    ['action', 'link']),
  contract('callout', 'callout', ['title', 'tone', 'text', 'content', 'slots.body', 'collapsed', 'collapsible'],
    ['text', 'rich'], ['paragraph', 'quote', 'expandable']),
  contract('card', 'body', [...SLOTS, 'span', 'tone'], [], ['cards', 'callout']),
  contract('cards', 'body', ['items', ...SLOTS], [], ['card', 'gallery', 'columns', 'list']),
  contract('code', 'body', ['code', 'text', 'content', 'value', 'lang', 'emphasis'], ['text'], ['paragraph', 'text']),
  contract('columns', 'body', ['columns'], [], ['cards', 'tabs']),
  contract('divider', 'divider', [], [], []),
  contract('embed', 'media', ['target', 'title', 'caption'], ['media'], ['video', 'figure']),
  contract('expandable', 'body', ['summary', 'open', 'blocks', 'children'], [], ['callout', 'tabs']),
  contract('eyebrow', 'summary', ['text', 'content'], ['text', 'rich'], ['heading', 'paragraph']),
  contract('figure', 'media', ['caption', 'child', 'src', 'alt', 'width', 'height', 'fit', 'crop'], ['media'],
    ['image', 'media', 'gallery']),
  contract('form', 'body', ['kind', 'title', 'questions', 'submit'], [], ['list']),
  contract('gallery', 'media', ['items', 'caption', 'layout'], [], ['cards', 'figure']),
  contract('heading', 'heading', ['heading', 'text', 'content', 'level', 'align', 'label'], ['text'],
    ['paragraph', 'eyebrow', 'quote', 'hero']),
  contract('hero', 'hero', ['heading', 'level', 'text', 'content', ...SLOTS], ['text'], ['heading', 'callout', 'card']),
  contract('image', 'media', ['src', 'alt', 'width', 'height'], ['media'], ['figure', 'media']),
  contract('link', 'action', ['href', 'label', 'title'], ['link'], ['action', 'button']),
  contract('list', 'body', ['items', 'ordered', 'start', 'task'], [], ['cards', 'steps', 'table']),
  contract('media', 'media', ['src', 'alt', 'caption', 'width', 'height'], ['media'], ['image', 'figure']),
  contract('paragraph', 'body', ['text', 'content', 'align'], ['text', 'rich'],
    ['heading', 'text', 'rich-text', 'quote', 'callout']),
  contract('pullquote', 'quote', ['text', 'content'], ['text', 'rich'], ['quote', 'paragraph']),
  contract('quote', 'quote', ['attribution', 'cite', 'text', 'content'], ['text', 'rich'],
    ['pullquote', 'paragraph', 'callout']),
  contract('rich-text', 'body', ['content', 'text', 'align'], ['rich', 'text'], ['paragraph', 'text']),
  contract('steps', 'body', ['steps'], [], ['list', 'tabs']),
  contract('table', 'body', ['columns', 'rows', 'head', 'headCol', 'header', 'cols', 'spans'], [], ['list']),
  contract('tabs', 'body', ['tabs'], [], ['expandable', 'steps', 'columns']),
  contract('text', 'body', ['text', 'content', 'align'], ['text', 'rich'], ['paragraph', 'rich-text', 'heading']),
  contract('toc', 'nav', ['items', 'depth', 'numbered', 'sticky'], [], ['list']),
  contract('video', 'media', ['src', 'poster', 'captions', 'loop'], ['media'], ['embed', 'figure']),
]);

/** The contract for a block type, or null for anything else (a prototype name, a non-string, an unknown type).
 * @param {unknown} type @returns {TypeContract | null} */
export function getTypeContract(type) {
  if (typeof type !== 'string') return null;
  const slot = apply(describe, undefined, [TYPE_CONTRACTS, type]);
  return slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : null;
}
