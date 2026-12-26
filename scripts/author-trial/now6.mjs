// Round two, fifth run: what follows a paste, moving a part, the place after a reload, and second sightings.
import { movePart, place } from './move2.mjs';
import { paste } from './paste2.mjs';

const BOTH = ['958', 'main'];
export const stories = {
  'after-a-paste': { on: BOTH, play: paste },
  'move-a-part': { on: BOTH, play: movePart },
  'place-after-reload': { on: BOTH, play: place },
};
