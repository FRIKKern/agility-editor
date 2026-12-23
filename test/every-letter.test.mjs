// No letter is lost in silence, on Agility's own page: the named moments, and work at random. every-letter-app.test.mjs
// has the same in an app, every-letter-kinds.test.mjs every kind of text, and every-letter-finds.test.mjs an editor
// that breaks it in each way we know.
import { lettersIn } from '../test-support/every-letter-tests.mjs';

lettersIn('Agility’s own page');
lettersIn('Agility’s own page', { once: true });
