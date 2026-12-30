// No letter is lost in silence, in an app that mounts the editor, with one click as the way into a text. The same as
// every-letter.test.mjs, which goes in with two presses.
import { lettersIn } from '../test-support/every-letter-tests.mjs';

lettersIn('an app', { once: true });
