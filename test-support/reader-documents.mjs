// Real section inputs for /api/draft. The walk is a long event notice. The product guide uses the
// two BarkPhone models in the Bark Norge demo. Both use the editor's automatic full-row placement.
import { startPage, START_IMAGE } from '../scripts/lib/start-page.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { richLetterSection } from './rich-letter-page.mjs';

const title = (id, level, heading) => ({ id, type: 'heading', level, heading });
const copy = (id, text) => ({ id, type: 'paragraph', text });
const link = (id, label, href) => ({ id, type: 'action', label, href });

function article(id, blocks) {
  const section = startPage();
  section.id = id;
  section.blocks = blocks;
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  return section;
}

export function readerDocuments() {
  const letter = richLetterSection();
  for (const block of letter.blocks) {
    if (block.type === 'image') block.src = START_IMAGE;
    if (block.id === 'soon') block.href = '#letter';
  }
  const walk = article('walk', [
    title('outing', 1, 'Sunday walk'),
    copy('invitation', 'Meet at the little red gate opposite the library at ten on Sunday morning. '
      + 'We will follow the river to the old mill, stop there for lunch and walk back through the woods. '
      + 'Children and dogs are welcome. Please keep dogs on a lead near the sheep.'),
    title('route', 2, 'Along the river'),
    copy('path', 'The first mile follows a level gravel path. Just past the footbridge, take the left fork '
      + 'to follow the water. The right fork leads to a flight of steep steps and a narrow stile.'),
    title('access', 3, 'A shorter route'),
    copy('return', 'Turn back at the bridge for a level walk of about an hour. There are benches on both banks.'),
    title('packing', 2, 'What to bring'),
    { id: 'bag', type: 'list', items: ['A packed lunch and water', 'A raincoat', 'Shoes with a good grip'] },
    link('back', 'Back to the meeting point', '#walk'),
  ]);
  const phone = article('barkphone', [
    title('product', 1, 'BarkPhone 17 Pro'),
    copy('choice', 'Vil du ha en telefon som ligger lett i hånden, eller en større skjerm for bilder og film? '
      + 'Prøv begge modellene i butikken før du bestemmer deg.'),
    title('models', 2, 'Velg modell'),
    title('screen', 3, 'Skjerm og batteri'),
    copy('compare', 'BarkPhone 17 Pro har en skjerm på 6,3 tommer. BarkPhone 17 Pro Max har en større '
      + 'skjerm på 6,9 tommer og lengre batteritid.'),
    title('try', 4, 'Prøv med én hånd'),
    copy('reach', 'Hold telefonen slik du pleier. Se om du når det øverste hjørnet uten å skifte grep.'),
    title('trade', 2, 'Bytt inn den gamle telefonen'),
    copy('prepare', 'Ta en sikkerhetskopi av bildene og meldingene dine før du leverer inn telefonen.'),
    link('again', 'Se modellene igjen', '#barkphone'),
  ]);
  return [createM1Page(), letter, walk, phone];
}
