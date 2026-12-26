#!/opt/homebrew/bin/bash
set -eu
cd -- "$(dirname -- "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

if ! command -v node >/dev/null; then
  printf '%s\n' 'Node.js 22 or newer is required.'
  exit 1
fi

node_version=$(node --version)
node_major=${node_version#v}
node_major=${node_major%%.*}
if [ "$node_major" -lt 22 ]; then
  printf '%s\n' 'Node.js 22 or newer is required.'
  exit 1
fi

exec node main.cjs
