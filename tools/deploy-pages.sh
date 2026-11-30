#!/usr/bin/env bash
# Build and publish dist/ to the gh-pages branch.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
tmp="$(mktemp -d)"
cp -r dist/* "$tmp"/
cd "$tmp"
git init -q -b gh-pages
git add -A
git -c user.name="Prafasta" -c user.email="rafagans02@gmail.com" commit -q -m "deploy: $(date +%F-%H%M)"
git remote add origin https://github.com/MrEuwn/pathfinder3d.git
git push -f origin gh-pages
rm -rf "$tmp"
echo "deployed: https://mreuwn.github.io/pathfinder3d/"
