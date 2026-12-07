import { runEditor } from './app.js';
import { demoOptions, demoSection } from './demo.js';

const app = runEditor(demoSection, { ...demoOptions, scheme: process.argv.includes('--light') ? 'light' : 'dark' });
process.exitCode = await app.done();
