import { cardWords, cleanWords } from './block-words.js';
import { isList, ownList, ownRecord } from './own-data.js';
import { safeActionUrl } from './page-url.js';
import { labelWords } from './rich-text.js';

/** Is there a link to add to the card paragraphs? When drawing, keep each link with its card.
 * @param {unknown} block @param {(text: string, href: string) => void} [write] */
export function cardLinks(block, write) {
  const b = ownRecord(block), group = b.type === 'cards';
  const items = group ? ownList(b.items).items : [];
  let found = false;
  for (let i = -1; i < items.length; i++) {
    const item = i < 0 ? b : ownRecord(items[i]);
    if (write && group) {
      const lines = cardWords(i < 0 ? { type: 'cards', slots: b.slots } : { type: 'cards', items: [item] });
      for (let j = 0; j < lines.length; j++) write(lines[j], '');
    }
    const value = item.action ?? ownRecord(item.slots).action;
    const actions = isList(value) ? ownList(value).items : [value];
    for (let j = 0; j < actions.length; j++) {
      const action = ownRecord(actions[j]);
      if (action.binding !== undefined) continue; // A field's address needs the document.
      const href = safeActionUrl(action.href);
      const label = cleanWords(labelWords('button', action.text)) || cleanWords(labelWords('button', action.label));
      if (!href || !label) continue;
      if (!write) return true;
      write(label, href);
      found = true;
    }
  }
  return found;
}
