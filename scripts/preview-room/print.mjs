// Prints lab-out as base64 lines, since the shared job uploads nothing.
import { readFileSync, readdirSync } from 'node:fs';
for (const dir of ['before', 'after']) {
  for (const name of readdirSync(`lab-out/${dir}`)) {
    const text = readFileSync(`lab-out/${dir}/${name}`).toString('base64');
    for (let i = 0, n = 0; i < text.length; i += 8000) {
      console.log(`FILE ${dir}-${name} ${n++} ${text.slice(i, i + 8000)}`);
    }
  }
}
