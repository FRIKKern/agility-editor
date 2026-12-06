// The plant: this repo's inputs with a hand-edited COVERAGE.md, and a hand-edited roadmap picture.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
export default (dir) => {
  for (const p of ['fe', 'feel', 'judge']) cpSync(join(root, p), join(dir, p), { recursive: true });
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs/COVERAGE.md'), '# Coverage\n\nEverything is covered.\n');
  // and a roadmap picture edited by hand to claim a milestone its data does not
  mkdirSync(join(dir, 'docs/brand'));
  writeFileSync(join(dir, 'docs/roadmap.json'), JSON.stringify({ milestones: [
    { id: 'M0', name: 'First', criteria: [{ text: 'a criterion', met: false }] }] }));
  writeFileSync(join(dir, 'docs/brand/roadmap.svg'), '<svg><desc>1 of 1 milestones done.</desc></svg>\n');
};
