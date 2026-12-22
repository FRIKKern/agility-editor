export NODE_OPTIONS=--max-old-space-size=2048
mkdir -p lab-out
sed 's/^  const sheet = await evaluate(SIGHT);/&\n  console.log("SIGHT", JSON.stringify(sheet), JSON.stringify(await evaluate(`[...document.querySelectorAll("main > *")].map((n) => [n.className || n.id || n.localName, Math.round(n.getBoundingClientRect().top), Math.round(n.getBoundingClientRect().bottom)]).concat([scrollY, document.documentElement.scrollHeight, document.querySelector(".inspector").style.maxHeight])`)));\n  await shot("sight.png");/' scripts/dev-viewport-phone.test.mjs > scripts/dev-lab-phone.test.mjs
AGILITY_EVIDENCE_DIR=lab-out node --test scripts/dev-lab-phone.test.mjs | grep -E "SIGHT|^ok|^not ok|error:"
node scripts/drop-lab/visit.mjs
node scripts/drop-lab/print.mjs
