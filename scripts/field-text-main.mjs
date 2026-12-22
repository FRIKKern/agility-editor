import { readFileSync, rmSync, writeFileSync } from 'node:fs';
const files = JSON.parse(readFileSync('scripts/field-text-main.json', 'utf8'));
for (const [path, text] of Object.entries(files)) if (text === null) rmSync(path); else writeFileSync(path, text);
