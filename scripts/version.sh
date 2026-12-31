#!/bin/bash
# The number of the next release. package.json tells the first two parts, so a new feature is
# announced there (1.1.0); the last part is the first one that no release has yet.
set -euo pipefail
cd "$(dirname "$0")/.."
line=$(sed -nE 's/^  "version": "([0-9]+\.[0-9]+)\.[0-9]+",$/\1/p' package.json)
[ -n "$line" ] || { echo "package.json has no version." >&2; exit 1; }
last=$(git ls-remote --tags origin "v$line.*" | sed -nE 's|.*refs/tags/v[0-9]+\.[0-9]+\.([0-9]+)$|\1|p' | sort -n | tail -1)
if [ -n "$last" ]; then echo "$line.$((last + 1))"; else echo "$line.0"; fi
