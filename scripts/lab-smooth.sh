# LAB, never merge. Tries the script that measures movement. Pictures and numbers are in the log.
set -u
git clone -q --depth 1 https://github.com/FRIKKern/fluid-editor "$RUNNER_TEMP/fluid"
node scripts/smooth.mjs --agility . --fluid "$RUNNER_TEMP/fluid" --out shots --rounds 1 --dpr 1 --shots --bare --film; s=$?
echo RUNS; gzip -c shots/runs.json | base64 -w 4000; echo RUNSEND
for f in shots/*.jpg; do echo "SHOT $f"; base64 -w 4000 "$f"; done; echo SHOTEND
for d in shots/film/*; do echo "$d $(ls "$d" | wc -l)"; done
exit $s
