// Round three, fourth run: the whole landing page with a change of mind, the phone and publishing, on both versions.
import { landing } from './landing.mjs';
import { sideBySide } from './tries.mjs';

const BOTH = ['new', 'main'];
export const stories = {
  'heading-then-text': { on: BOTH, play: sideBySide.heading },
  landing: { on: BOTH, play: landing },
};
