// Round two, seventh run: what readers get after a move, and where the next block goes after a paste.
import { covered, pasteInOld } from './move3.mjs';

const BOTH = ['958', 'main'];
export const stories = {
  'part-moved-with-keys': { on: BOTH, play: covered('part') },
  'part-moved-seven-rows': { on: BOTH, play: covered('seven') },
  'shift-and-arrow-down': { on: BOTH, play: covered('one key') },
  'paste-over-words-web': { on: BOTH, play: pasteInOld('weblong') },
  'paste-over-words-mail': { on: BOTH, play: pasteInOld('mail') },
};
