import { isRecord } from '../model/binding.js';
import { paragraphWords } from '../model/block-words.js';

/** @param {unknown} value @returns {value is string} */
export function hasText(value) {
  return typeof value === 'string' && /[^\s\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Mark}]/u.test(value);
}

/** @param {import('../model/binding.js').BindingBlock} block @param {boolean} media */
export function blockTitle(block, media) {
  const heading = block.type === 'heading' ? block.heading : undefined;
  const actionLabel = ['link', 'button'].includes(block.type) ? block.label : undefined;
  const callout = block.type === 'callout' ? block.title : undefined; // its title reads above its body
  const childCaption = isRecord(block.child) ? block.child.caption : undefined;
  const contentCaption = isRecord(block.content) ? block.content.caption : undefined;
  const caption = media ? [block.caption, childCaption, contentCaption, block.text].find(hasText) : undefined;
  const content = media ? undefined : paragraphWords(block) ?? block.content;
  const slotTitle = isRecord(block.slots) ? block.slots.title : undefined;
  const names = [block.label, block.title, block.name, slotTitle];
  // A figure is titled by the words Web draws under it (`figureCaption`): an explicitly empty caption leaves its
  // title row empty, and with no caption words it falls back to the names alone, never to its id or type.
  const figure = block.type === 'figure' || block.type === 'image';
  if (figure && typeof block.caption === 'string' && caption === undefined) return '';
  const displayText = typeof heading === 'string' ? heading : block.text;
  if (typeof displayText === 'string' && !hasText(displayText)) return [callout, caption, ...names].find(hasText) ?? '';
  const fallback = [...names, block.caption, figure ? undefined : block.id];
  if (block.type === 'action') return [block.text, ...fallback].find(hasText) ?? block.type;
  return [heading, actionLabel, callout, caption, block.text, content, ...fallback].find(hasText)
    ?? (figure ? '' : block.type);
}
