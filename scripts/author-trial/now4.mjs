// Round two, third run: a paste and what follows it, Show, the clock, and the next day.
import { nextDay, timed } from './day2.mjs';
import { show } from './now2.mjs';
import { paste } from './paste2.mjs';

const BOTH = ['958', 'main'];
export const stories = {
  'after-a-paste': { on: BOTH, play: paste },
  'switch-after-show-1440': show(1440),
  'switch-after-show-390': show(390),
  'switch-after-show-1440-long': { ...show(1440, true), on: ['958'] },
  'next-day': { play: nextDay },
  clock: { on: BOTH, play: timed },
};
