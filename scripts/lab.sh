#!/bin/sh
# Lab only, never merged: the browser tests that were mended last.
node --test --test-reporter=tap --test-concurrency=2 scripts/m2-captures.mjs scripts/dev-fields-persist.test.mjs \
  scripts/dev-tui-fit.test.mjs scripts/dev-inspector-collections.test.mjs scripts/dev-inspector-long-path.test.mjs
