// Round two, last run: two quick presses low on the screen, with a finger and with a mouse.
import { twice } from './tap2.mjs';

const BOTH = ['958', 'main'];
export const stories = {
  'pressed-twice-390': { on: BOTH, width: 390, play: twice },
  'pressed-twice-1440': { on: BOTH, play: twice },
};
