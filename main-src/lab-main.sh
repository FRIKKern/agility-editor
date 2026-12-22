# LAB, never merge.
for f in article-keys choose-blocks; do cp main-src/before-$f.js src/element/$f.js; done
node --max-old-space-size=2048 --test src/element/article-lift.test.mjs
exit 1
