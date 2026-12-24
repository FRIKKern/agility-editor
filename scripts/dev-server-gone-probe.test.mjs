// A draft, never merged: which part keeps the page from opening, the proxy or the agent's stream.
import { test } from 'node:test';
import { lonelyAuthor } from './lib/server-gone.mjs';

for (const watched of [true, false]) for (const through of [true, false])
  test(`opens, ${watched ? 'watched' : 'alone'}, ${through ? 'through the proxy' : 'straight'}`, async (t) => {
    const a = await lonelyAuthor(t, { watched, through });
    console.log(`GONE OPEN ${watched} ${through} ${JSON.stringify(await a.texts())}`);
  });
