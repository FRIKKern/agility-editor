// Round three, third run: four ways to put things side by side, the landing page with a change of mind, and an article.
import { article, landing } from './landing.mjs';
import { sideBySide } from './tries.mjs';

const BOTH = ['new', 'main'];
export const stories = {
  'beside-text': { on: BOTH, play: sideBySide.text },
  'beside-lower': { on: BOTH, play: sideBySide.lower },
  'beside-split': { on: BOTH, play: sideBySide.split },
  'beside-numbers': { on: BOTH, play: sideBySide.numbers },
  article: { play: article },
  landing: { play: landing },
};
