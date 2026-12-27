// Reading order inside a pane. Inputs are tui-detail's own-data copies (dense lists, records without prototypes).
import { listLines, listOf } from '../model/list-items.js';
import { richText } from '../model/rich-text.js';
import { actionDestination, actionLabel } from './tui-destination.js';
import { apply, isArray, push, trimmed } from './tui-transform-read.js';

const SavedSet = Set, has = Set.prototype.has, include = Set.prototype.add;
const encode = encodeURIComponent, split = String.prototype.split;
const empty = Object.freeze({ __proto__: null });
const record = (/** @type {any} */ v) => v && typeof v === 'object' && !isArray(v) ? v : empty;

/** @param {any} value @param {(item: any, index: number) => void} visit */
function each(value, visit) {
  if (isArray(value)) {
    for (let i = 0; i < value.length; i++) visit(value[i], i);
  } else if (value != null) visit(value, 0);
}

/** @param {any} block @param {(text: string) => string} clean */
export function catalogWords(block, clean) {
  /** @type {string[]} */ const out = [];
  const blank = new SavedSet();
  const words = (/** @type {any} */ value) => clean(richText(value));
  const add = (/** @type {string} */ text) => { if (text) push(out, text); };
  const address = (/** @type {any} */ href) => actionDestination({ type: 'action', href });
  function links(/** @type {any} */ value, seen = new SavedSet()) {
    if (!value || typeof value !== 'object' || apply(has, seen, [value])) return;
    apply(include, seen, [value]);
    each(value, item => {
      if (isArray(item)) return links(item, seen);
      const b = record(item);
      if (b === empty) return;
      if (b.href || record(b.attrs).href) add(address(b.href ?? record(b.attrs).href));
      links(b.marks, seen);
      if (b.type === 'list') return links(b.items, seen);
      if (b.text != null || b.content != null) links(b.children, seen);
      links(b.blocks ?? b.heading ?? b.text ?? b.content ?? b.inline ?? b.runs ?? b.children ?? b.value, seen);
    });
  }
  function prose(/** @type {any} */ value) {
    add(words(value));
    links(value);
  }
  function picture(/** @type {any} */ item) {
    const b = record(item), child = record(b.child), content = record(b.content);
    prose(b.alt ?? child.alt ?? content.alt);
    prose(b.caption ?? child.caption ?? content.caption);
  }
  function action(/** @type {any} */ item) {
    const b = record(item), href = address(b.href ?? record(b.attrs).href);
    if (b.binding) return;
    add(actionLabel(b.type ?? 'action', words(b.text ?? b.label ?? b.title ?? item)));
    if (href) add('→ ' + href);
  }
  function card(/** @type {any} */ item) {
    const b = record(item), slots = record(b.slots);
    prose(b.heading ?? b.title ?? slots.title);
    const body = b.text ?? b.body ?? b.content ?? slots.body;
    const children = record(body).blocks ?? record(body).children;
    const list = isArray(body) && body.length && record(body[0]).type === 'paragraph';
    if (children || list) each(children ?? body, visit);
    else prose(body);
    each(b.media ?? slots.media, picture);
    each(b.action ?? slots.action, action);
  }
  function row(/** @type {any} */ value) {
    const cells = isArray(value) ? value : record(value).cells;
    if (!isArray(cells) || !cells.length) return false;
    let line = '|';
    each(cells, cell => {
      const c = record(cell), raw = c.header ?? c.label ?? c.text ?? c.content ?? c.value ?? cell;
      const text = typeof raw === 'number' || typeof raw === 'boolean' ? '' + raw : words(raw);
      line += (text ? ' ' + text : '') + ' |';
    });
    add(line);
    links(cells);
    return true;
  }
  function nested(/** @type {any} */ item) {
    const b = record(item);
    each(isArray(item) ? item : b.blocks ?? b.children, visit);
  }
  function visit(/** @type {any} */ item) {
    const b = record(item);
    if (b !== block && b.binding) return;
    // Shared empty branches cost one walk. A visible block belongs in every place that uses it.
    if (b !== empty && apply(has, blank, [b])) return;
    const before = out.length;
    draw(b, item);
    if (b !== empty && before === out.length) apply(include, blank, [b]);
  }
  function draw(/** @type {any} */ b, /** @type {any} */ item) {
    switch (b.type) {
      case 'text': return prose(b.text ?? b.content ?? b.value);
      case 'rich-text': case 'eyebrow': case 'pullquote': return prose(b.text ?? b.content);
      case 'hero': case 'card': return card(b);
      case 'cards':
        if (b.slots) card({ __proto__: null, slots: b.slots });
        return each(b.items, card);
      case 'table':
        if (!row(b.head ?? b.header)) row(b.columns);
        return each(b.rows ?? record(b.content).rows, row);
      case 'code':
        return each(apply(split, richText(b.code ?? b.text ?? b.content ?? b.value), ['\n']), line => add(clean(line)));
      case 'columns': return each(b.columns, nested);
      case 'expandable': prose(b.summary); return nested(b);
      case 'steps': return each(b.steps, (step, i) => {
        const s = record(step);
        add(trimmed(`${i + 1}. ${words(s.title)}`));
        links(s.title);
        prose(s.text ?? s.content ?? (typeof step === 'string' ? step : undefined));
        nested(step);
      });
      case 'tabs': return each(b.tabs, tab => {
        prose(record(tab).label ?? record(tab).title);
        nested(tab);
      });
      case 'toc': return each(b.items, entry => {
        const e = record(entry);
        const label = e.text ?? e.content ?? e.title ?? e.label;
        if (label == null) add(words(entry));
        else prose(label);
        let href = address(e.href);
        try { if (typeof e.anchor === 'string') href = '#' + encode(trimmed(e.anchor)); } catch {}
        if (href) add('→ ' + href);
      });
      case 'gallery': each(b.items, picture); return prose(b.caption);
      case 'image': case 'figure': case 'media': return picture(b);
      case 'link': case 'button': case 'action': return action(b);
      case 'list':
        each(listLines(listOf(b)), line => add(line.marker + ' ' + line.text));
        return links(b.items);
      case 'callout': case 'quote':
        prose(b.title);
        prose(b.text ?? b.content ?? record(b.slots).body);
        return prose(b.attribution);
      default: prose(item);
    }
  }
  switch (block.type) {
    case 'rich-text': case 'text': case 'eyebrow': case 'pullquote':
    case 'hero': case 'table': case 'code': case 'card': case 'cards': case 'columns':
    case 'expandable': case 'steps': case 'tabs': case 'toc': case 'gallery': visit(block);
  }
  return out;
}
