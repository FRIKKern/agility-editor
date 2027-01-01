import { canvasLabel } from './block-name.js';
import { cardWords } from './block-words.js';
import { isList, ownList, ownRecord } from './own-data.js';

/** @param {Record<string, any>} item */
function actionOf(item) {
  const slots = ownRecord(item.slots);
  return item.action ?? (slots.hidden === true ? undefined : slots.action);
}

/** A button can be the only content. Leave collections without buttons on the prose path.
 * @param {unknown} block */
export function hasCardAction(block) {
  const data = ownRecord(block);
  if (data.hidden === true || ownRecord(data.binding).field) return false;
  const items = data.type === 'cards' ? ownList(data.items).items : [];
  for (let i = -1; i < items.length; i++) {
    const item = i < 0 ? data : ownRecord(items[i]);
    const action = actionOf(item);
    if (isList(action) ? ownList(action).items.length : action) return true;
  }
  return false;
}

/** Choose before projecting, so a missing field cannot reveal an older slot.
 * @param {Record<string, any>} item @param {boolean} lead */
export function cardFields(item, lead) {
  const action = actionOf(item);
  if (lead && (item.type === 'card' || !cardWords(item).length)) {
    const title = typeof item.text === 'string' ? item.text : typeof item.content === 'string'
      ? item.content : canvasLabel(/** @type {any} */ (item), '');
    return { title, action };
  }
  const slots = ownRecord(item.slots);
  const title = lead ? slots.title : item.title ?? slots.title;
  const body = lead ? slots.body : item.text ?? item.body ?? item.content ?? slots.body;
  return { title, body, action, binding: item.binding };
}
