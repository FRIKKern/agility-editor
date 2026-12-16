// The starter draws pages with the editor's own renderer in ../../src, outside this app's folder, so the repo is the
// root Next traces files from.
import { fileURLToPath } from 'node:url';

export default { experimental: { externalDir: true }, outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)) };
