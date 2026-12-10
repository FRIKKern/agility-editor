import { isRecord } from './binding.js';
import { hasText } from './block-words.js';
import { shortLabel } from './short-label.js';

/** @param {unknown} block */
export function isImageBlock(block) {
  return isRecord(block) && (block.type === 'figure' || block.type === 'image');
}

/** The editor name of a figure, including the image slots used by earlier drafts.
 * @param {import('./binding.js').DocValues} block @param {string} fallback */
export function imageName(block, fallback) {
  const child = isRecord(block.child) ? block.child : {};
  const content = isRecord(block.content) ? block.content : {};
  const alt = block.alt ?? content.alt ?? child.alt;
  const caption = block.caption ?? block.text ?? child.caption ?? content.caption;
  const name = [block.label, alt, caption].find(hasText);
  if (name) return shortLabel(name.trim());
  return fallback && (block.decorative === true || block.decorative === 'yes') ? 'Image (decorative)' : fallback;
}

/** The opening sentence shared by Email and the Proof. @param {string} label */
export function missingAltText(label) {
  return `${label ? `Image “${shortLabel(label)}”` : 'An image'} has no alt text`;
}
