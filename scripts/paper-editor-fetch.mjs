// TEMPORARY, until the paper editor is a pinned package: writes the pinned bytes to <file>, checked against their hash.
//   node scripts/paper-editor-fetch.mjs <file>
import { writeFileSync } from 'node:fs';
import { ADDRESS, paperEditorBytes } from './lib/paper-editor.mjs';

const [file] = process.argv.slice(2);
if (!file) throw new Error('Name the file to write.');
const res = await fetch(ADDRESS);
if (!res.ok) throw new Error(`The paper editor could not be fetched: ${res.status}.`);
writeFileSync(file, paperEditorBytes(Buffer.from(await res.arrayBuffer())).body);
