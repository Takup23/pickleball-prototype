#!/bin/sh
set -eu
cd "$(dirname "$0")"
# Keep Wrangler's own state and all repository metadata outside the asset root.
stage=$(mktemp -d)
mkdir "$stage/public"
cp index.html pacific-open.jpg "$stage/public/"
cp wrangler.jsonc "$stage/"
cd "$stage"
"${WRANGLER:-wrangler}" deploy --config wrangler.jsonc
