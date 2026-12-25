#!/bin/sh
# `sh deploy.sh` publishes. `sh deploy.sh dev` runs the same thing locally.
set -eu
cd "$(dirname "$0")"
# Keep Wrangler's own state and all repository metadata outside the asset root.
stage=$(mktemp -d)
mkdir "$stage/public"
cp -R index.html pacific-open.jpg js "$stage/public/"
cp -R wrangler.jsonc worker js "$stage/"
cd "$stage"
command=${1:-deploy}
[ $# -gt 0 ] && shift
# Unquoted on purpose: WRANGLER may be two words, such as "npx wrangler".
${WRANGLER:-wrangler} "$command" --config wrangler.jsonc "$@"
