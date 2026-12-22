# LAB, never merge.
for f in keyboard article-keys; do cp main-src/before-$f.js src/element/$f.js; done
node --max-old-space-size=2048 --test src/element/article-lift.test.mjs src/element/article-every-key.test.mjs
node --max-old-space-size=2048 --test scripts/m2-captures.mjs
exit 1
