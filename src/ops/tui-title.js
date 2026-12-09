import { isRecord } from '../model/binding.js';
import { paragraphWords } from '../model/block-words.js';

/** @param {import('../model/binding.js').BindingBlock} block @param {boolean} media */
export function blockTitle(block, media) {
  const heading = block.type === 'heading' ? block.heading : undefined;
  const action = ['action', 'link', 'button'].includes(block.type) ? block.label : undefined;
  const callout = block.type === 'callout' ? block.title : undefined; // its title reads above its body
  const childCaption = isRecord(block.child) ? block.child.caption : undefined;
  const contentCaption = isRecord(block.content) ? block.content.caption : undefined;
  const caption = media ? block.caption ?? childCaption ?? contentCaption : undefined;
  const content = media ? undefined : paragraphWords(block) ?? block.content;
  const slotTitle = isRecord(block.slots) ? block.slots.title : undefined;
  const candidates = [heading, action, callout, caption, block.text, content, block.title, slotTitle,
    block.caption, block.label, block.name, block.id];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) return value;
  }
  return block.type;
}
