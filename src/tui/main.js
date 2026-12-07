import { runEditor } from './app.js';
import { demoOptions, demoSection } from './demo.js';

const app = runEditor(demoSection, { ...demoOptions, scheme: process.argv.includes('--light') ? 'light' : 'dark' });
const stopOnEnd = () => app.stop();
process.stdin.once('end', stopOnEnd);
try {
  process.exitCode = await app.done();
} finally {
  process.stdin.off('end', stopOnEnd);
}
