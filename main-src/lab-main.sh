# LAB, never merge.
cp main-src/before-choose-blocks.js src/element/choose-blocks.js
cp main-src/before-article-keys.js src/element/article-keys.js
node --test src/element/article-choose-again.test.mjs
exit 1
