#!/bin/bash
# Run the TikLive test harness over every game (or the slugs passed as args).
# Exit code 0 = all games PASS.
set -e
cd "$(dirname "$0")/.."
node tests/harness.mjs "$@"
