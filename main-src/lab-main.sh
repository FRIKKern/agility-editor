# LAB, never merge.
for f in article-keys key-note bp-agility choose-blocks host-local; do cp main-src/before-$f.js src/element/$f.js; done
node --max-old-space-size=2048 --test src/element/key-note-layout.test.mjs
exit 1
