// Prints lab-out as base64 lines, since the shared job uploads nothing.
import { readdirSync, readFileSync } from 'node:fs';
for (const name of readdirSync('lab-out')) {
  const text = readFileSync(`lab-out/${name}`).toString('base64');
  for (let i = 0, n = 0; i < text.length; i += 8000) console.log(`FILE ${name} ${n++} ${text.slice(i, i + 8000)}`);
}
