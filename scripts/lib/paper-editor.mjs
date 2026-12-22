// Which shared paper editor the page loads: the one place that holds its address and hash (decision 0011).
// TEMPORARY: the editor has no published package yet, so a run that wants it names a file with these exact bytes in
// AGILITY_PAPER_EDITOR (node scripts/paper-editor-fetch.mjs <file> fetches it). Without it the page keeps its plain
// text box. These bytes are a trial, not a release. Once it is a pinned package this reads
// node_modules, and the variable goes.
// The path the browser fetches holds the hash, so a switch or a rollback never meets an old copy in a cache.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const COMMIT = '9b423c8098a667319b1009ec8710451cc34b3bf7';
export const SHA256 = 'e76f9dcb9694443d345e417b574542b0c39ad1622e79f124f2267cf16865510e';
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
