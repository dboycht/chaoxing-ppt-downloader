#!/opt/homebrew/bin/bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
version=$(node --print 'require("./package.json").version')
output="out/chaoxing-ppt-downloader-${version}-macos-lite.zip"
mkdir -p out
stage=$(mktemp -d out/.package-macos.XXXXXX)
trap 'rm -rf -- "$stage"' EXIT
test -x Start.command
zip -q -X "$stage/package.zip" Start.command LICENSE README.md package.json main.cjs courseware.cjs \
  browser/capture.cjs browser/cdp.cjs browser/download.cjs browser/launch.cjs \
  assets/panel-icon.png macos/desktop.cjs macos/choose-folder.applescript \
  ui/index.html ui/panel.js ui/style.css
unzip -tq "$stage/package.zip"
mv -- "$stage/package.zip" "$output"
wc -c "$output"
