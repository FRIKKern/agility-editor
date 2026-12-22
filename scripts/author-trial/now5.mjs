// Round two, fourth run: a slow server with a save that fails, the keyboard alone, and the phone.
import { keys } from './keys2.mjs';
import { phone } from './phone2.mjs';
import { slow } from './slow2.mjs';

const BOTH = ['958', 'main'];
export const stories = {
  'slow-and-an-error': { on: BOTH, play: slow('error 500') },
  'slow-and-lost': { on: BOTH, play: slow('lost', 'It sounds like a trick') },
  'keyboard-only': { on: BOTH, play: keys },
  'phone-visit': { on: BOTH, width: 390, play: phone },
};
