# LAB, never merge. The script that measures movement: numbers, and a film of the two editors side by side, in the log.
set -u
(sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg) > /dev/null 2>&1; which ffmpeg
git clone -q --depth 1 https://github.com/FRIKKern/fluid-editor "$RUNNER_TEMP/fluid"
timeout 540 node scripts/smooth.mjs --agility . --fluid "$RUNNER_TEMP/fluid" --out shots --rounds 2 --dpr 1 --shots --film --made 'filmed on GitHub'; s=$?
FFMPEG=$(which ffmpeg) nice -n 5 node scripts/film.mjs shots shots/film.mp4 || s=1
echo RUNS; gzip -c shots/runs.json | base64 -w 4000; echo RUNSEND
for f in shots/film.mp4 shots/*-start.jpg shots/failed-*.jpg; do [ -f "$f" ] && { echo "SHOT $f"; base64 -w 4000 "$f"; }; done; echo SHOTEND
exit $s
