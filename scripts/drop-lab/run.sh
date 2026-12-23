export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
for i in 1 2 3 4 5; do node scripts/text-owner.mjs --only '^(Compact is pressed with an empty form|an agent changes another paragraph while a text is open that nobody writes in)' | grep -E '^(pass|RED|[0-9]+ of)|TEXT-OWNER'; done
true
