// The editor with a picture's panel open, for tests that choose photos from the computer.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OPEN_DETAILS } from './details.mjs';
import { EDITOR, openEditor, until } from './dev-editor-tab.mjs';

export const PANEL = '[data-slot=agility-block-inspector]';
export const ALT = `${PANEL} [name=alt]`, CAPTION = `${PANEL} [name=caption]`;
export const FILE = `${PANEL} input[type=file]`, FIELD = `${PANEL} ui-field:has([name=src])`;
export const button = (/** @type {string} */ name) => `${PANEL} ui-button[aria-label="${name}"] [data-slot=button]`;
export const query = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const CAPTURES = process.env.AGILITY_PHOTO_CAPTURES;

/** @param {import('node:test').TestContext} t @param {(section: any) => void} [edit] @param {number} [width]
 * @param {'light' | 'dark'} [scheme] */
export async function openPhotoTab(t, edit, width = 1440, scheme = 'light') {
  const dir = await mkdtemp(join(tmpdir(), 'agility-photo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const tab = await openEditor(t, width, scheme, edit, CAPTURES), { evaluate, send, draft } = tab;
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  /** How large the window is and how many device pixels a CSS pixel has. @param {number} w @param {number} sharp */
  const view = (w, sharp) => send('Emulation.setDeviceMetricsOverride',
    { width: w, height: 900, deviceScaleFactor: sharp, mobile: false });
  const saved = async (id = 'img') => (await draft()).section.blocks.find((block) => block.id === id);
  const select = async (/** @type {string} */ id) => {
    await evaluate(`${EDITOR}.select([${JSON.stringify(id)}])`);
    await until(() => evaluate(`${OPEN_DETAILS}
      && ${query(ALT)}?.checkVisibility() && ${EDITOR}.selected[0] === ${JSON.stringify(id)}`),
      `the panel for ${id}`);
  };
  const said = () => evaluate(`[...${query(FIELD)}.querySelectorAll('[role=alert], [role=status]')]
    .filter((node) => node.checkVisibility()).map((node) => node.textContent).filter(Boolean).join(' ')`);
  /** Chooses a file, as the system's picker would hand it over, and gives its path. @param {string} name
   * @param {Buffer} bytes */
  const choose = async (name, bytes) => {
    const path = join(dir, name);
    await writeFile(path, bytes);
    await evaluate(`(() => {
      clearInterval(window.beat);
      window.longest = 0;
      let last = performance.now();
      window.beat = setInterval(() => {
        const now = performance.now();
        window.longest = Math.max(window.longest, now - last);
        last = now;
      }, 10);
    })()`);
    // As Choose image… does, so the same file can be chosen again.
    await evaluate(`${query(FILE)}.value = ''`);
    const { result } = await send('Runtime.evaluate', { expression: query(FILE) });
    await send('DOM.setFileInputFiles', { files: [path], objectId: result.objectId });
    return path;
  };
  /** The longest the page stood still since the last file was chosen, in ms. */
  const longest = () => evaluate('Math.round(window.longest)');
  const settled = () => until(() => evaluate(`${EDITOR}.readOnly === false`), 'the save to end');
  const keep = async (/** @type {string} */ name, /** @type {string} */ dataUrl) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    await writeFile(join(CAPTURES, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
  };
  const reload = async () => {
    await send('Page.reload');
    await tab.ready();
  };
  return { ...tab, view, saved, select, said, choose, longest, settled, keep, reload };
}
