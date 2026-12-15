import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default function plant(root) {
  mkdirSync(join(root, 'docs/images'), { recursive: true });
  writeFileSync(join(root, 'README.md'), `TODO

[bad][ref] [jump](#vanished)

[ref]: missing.md

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="bad.svg 1x, lost.png 2x">
  <img alt="" src="docs/images/hero.svg">
</picture>`);
  writeFileSync(join(root, 'bad.svg'), '<svg>');
  writeFileSync(join(root, 'docs/images/hero.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 829 500">
    <script/><foreignObject/><image href="remote.png"/>
    <style>.spin{animation:load 1s steps(2.5,end);fill:url(sample.svg)}</style>
  </svg>`);
}
