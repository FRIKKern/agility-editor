# LAB, never merge. The words cut-off mend: its test before and after, and Check page on an article whose first font
# has a tall box, before and after.
export NODE_OPTIONS="--max-old-space-size=2048 $NODE_OPTIONS"
s=0
fc-list : family | sort -u | head -60
before() { sed -i 's/pastBelow(el, window);/Math.max(0, el.scrollHeight - el.clientHeight);/' judge/browser/measure.mjs
  git diff --quiet -- judge/browser/measure.mjs && { echo "LAB: the old measuring was not put back"; exit 1; }; }
after() { git checkout -q -- judge/browser/measure.mjs; }
echo "=== LAB past-box, AFTER: must pass"
node --test judge/browser/past-box.test.mjs || { s=1; echo "LAB WRONG: past-box after"; }
echo "=== LAB reader page, AFTER: must be as it should"
node scripts/lab-reader.mjs || { s=1; echo "LAB WRONG: reader page"; }
before
echo "=== LAB reader page, BEFORE: only the first two wrong"
node scripts/lab-reader.mjs
echo "=== LAB past-box, BEFORE: must fail"
node --test judge/browser/past-box.test.mjs && { s=1; echo "LAB WRONG: past-box before passed"; }
after
node -e '
const fs = require("fs"), f = "scripts/lib/dev-live-page.mjs", s = fs.readFileSync(f, "utf8"), at = "LIVE_CSS = `";
if (s.split(at).length !== 2) throw new Error("no one place for the font");
const face = "@font-face { font-family: \"Iowan Old Style\"; font-weight: 100 900; size-adjust: 120%; ascent-override: 86.3%; "
  + "descent-override: 27.4%; line-gap-override: 0%; src: local(\"Liberation Serif\"), local(\"LiberationSerif\"); }\n";
fs.writeFileSync(f, s.replace(at, () => at + face));' || s=1
echo "=== LAB article, AFTER: must pass"
node scripts/lab-article-check.mjs . after.txt scripts/lab-page.json || { s=1; echo "LAB WRONG: article after"; }
before
echo "=== LAB article, BEFORE: must fail"
node scripts/lab-article-check.mjs . before.txt scripts/lab-page.json; [ $? = 1 ] || { s=1; echo "LAB WRONG: article before"; }
after
echo "=== LAB ended $s"
exit $s
