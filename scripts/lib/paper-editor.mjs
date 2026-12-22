// Which shared paper editor the page loads: the one place that holds its address and hash (decision 0011).
// TEMPORARY: the editor has no published package yet, so a run that wants it names a file with these exact bytes in
// AGILITY_PAPER_EDITOR (node scripts/paper-editor-fetch.mjs <file> fetches it). Without it the page keeps its plain
// text box. These bytes (contract 1.27.0) are a trial, not a release. Once it is a pinned package this reads
// node_modules, and the variable goes.
// The path the browser fetches holds the hash, so a switch or a rollback never meets an old copy in a cache.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const COMMIT = 'f9b8a5bd9bf9f418279de8742141c63680fa4843';
export const SHA256 = '0060430034f606e60f4f288f40ce548ac54ac6b61e648a404588d9880c92dddf';
export const ADDRESS = `https://raw.githubusercontent.com/FRIKKern/barkpark/${COMMIT}/api/priv/static/assets/`
  + 'bp-paper-editor.bundle.js';

/** Refuses any other bytes. @param {Buffer} body @param {string} [sha256] */
export function paperEditorBytes(body, sha256 = SHA256) {
  const found = createHash('sha256').update(body).digest('hex');
  if (found !== sha256) throw new Error(`The paper editor file has hash ${found}, not ${sha256}.`);
  const integrity = `sha256-${Buffer.from(sha256, 'hex').toString('base64')}`;
  return { body, path: `/paper-editor/${sha256}.js`, integrity,
    headers: { 'cache-control': 'public, max-age=31536000, immutable' } };
}

/** @typedef {ReturnType<typeof paperEditorBytes>} PaperEditor */

/** The editor this server offers, or null. @returns {PaperEditor | null} */
export function paperEditorAsset() {
  const file = process.env.AGILITY_PAPER_EDITOR;
  return file ? paperEditorBytes(readFileSync(file)) : null;
}

/** Names the editor in a served page. src/canvas/paper-editor.js reads it.
 * @param {string} html @param {PaperEditor | null} paper */
export const withPaperEditor = (html, paper) => !paper ? html : html.replace('</head>',
  `<meta name="agility-paper-editor" content="${paper.path}" data-integrity="${paper.integrity}">\n</head>`);
