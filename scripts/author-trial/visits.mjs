// Round three, second run: the landing page and a short article, on what main will be today and on main as it is.
import { article, landing } from './landing.mjs';

const BOTH = ['new', 'main'];
export const stories = { landing: { on: BOTH, play: landing }, article: { on: BOTH, play: article } };
