# LAB, never merge. LAT-1 on main's code and on the new code, ten times each, taking turns on one machine.
mkdir -p ../m && cp -R . ../m/ && (cd ../m && cp -R main-src/tree/src/. src/ && xargs rm < main-src/added.txt)
(cd ../m && git status --short src | head -20)
for i in 1 2 3 4 5 6 7 8 9 10; do
  order="m new"; [ $((i % 2)) = 0 ] && order="new m"
  for side in $order; do
    dir=.; [ $side = m ] && dir=../m
    (cd $dir && node --max-old-space-size=2048 --test judge/browser/m1-feel.test.mjs > /tmp/feel.txt 2>&1
    echo "RUN $i $side exit $? $(grep -m1 -oE '"?id"?:"LAT-1","status":"[a-z]+","measured":\{[^}]*\}' /tmp/feel.txt) $(grep -oE 'duration_ms [0-9]+' /tmp/feel.txt)")
  done
done
