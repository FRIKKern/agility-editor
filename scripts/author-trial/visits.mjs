// Round three, last run: a page that is published already, and three columns made with numbers.
import { byNumbers, published } from './again.mjs';

const BOTH = ['new', 'main'];
export const stories = {
  'published-already': { on: BOTH, play: published },
  'columns-by-numbers': { on: BOTH, play: byNumbers },
};
