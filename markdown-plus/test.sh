#!/bin/bash
# macOS, Pi Roam 1.12.0. Only the disposable copy is patched or run.
set -euo pipefail
umask 077
unset CDPATH
base=$(cd "$(dirname "$0")" && pwd -P)
runtime="${PI_ROAM_APP:-/Applications/Pi Roam.app}/Contents/Resources/runtime"
modules="$runtime/pi-roam/node_modules"
bin="$runtime/node/bin"
chrome=${CHROMIUM_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}
fail() { echo "test.sh: $*" >&2; exit 1; }
[[ $# == 0 ]] || fail 'Use PI_ROAM_APP and CHROMIUM_BIN to override application paths.'
[[ $runtime == /* && -f $bin/node && -x $bin/node && -d $modules ]] || fail 'Set PI_ROAM_APP to the absolute path to a stock Pi Roam.app.'
[[ $chrome == /* && -f $chrome && -x $chrome ]] || fail 'Set CHROMIUM_BIN to an absolute Chrome/Chromium executable path.'
tsc=$(type -P tsc) || fail 'TypeScript is required (tsc on PATH).'
[[ $tsc == /* ]] || tsc="$PWD/$tsc"

# Keep socket paths short. Don't inherit the caller's Pi, browser, model or Node settings.
lab=$(mktemp -d /private/tmp/mdplus.XXXXXXXX)
trap 'rm -rf -- "$lab"' EXIT
mkdir "$lab/home" "$lab/tmp" "$lab/code"
export HOME="$lab/home" TMPDIR="$lab/tmp"
export PATH="$bin:/usr/bin:/bin:/usr/sbin:/sbin"
run() {
  env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
    CHROMIUM_BIN="$chrome" PI_ROAM_BROWSER_TESTS=1 PI_ROAM_SHOTS="$lab/shots" "$@"
}
(
  cd "$runtime"
  echo '5d384d0639b4986f419b418bb3c35e82244a4240e8e81b5ee20ff7b8df262ec0  MANIFEST' | run shasum -a 256 -c -
)
[[ $(run node -v) == v26.* ]] || fail 'Expected bundled Node 26.'
run node -v
run "$tsc" --version

check() (
  cd "$1/@earendil-works/pi-roam"
  run node -e '
    const assert = require("node:assert/strict");
    assert.equal(require("./package.json").version, "1.12.0", "Pi Roam version");
    assert.equal(require("./build.json").build, "202612251826", "Pi Roam build");
    assert.equal(require("../elanor-markdown/package.json").version, "0.3.1", "Elanor Markdown version");
  '
  run shasum -a 256 -c "$base/patches/pi-roam-1.12.0.sha256"
)
check "$modules"
cp -cR "$modules" "$lab/node_modules"
cp -R "$base/plugin" "$base/tests" "$lab/code/"
cd "$lab/code"
# Require a self-contained app bundle, not a workspace linked to a live installation.
links=$(find "$lab/node_modules" plugin tests -type l -print)
[[ -z $links ]] || fail 'Symlinks found in the copied dependencies, plugins or tests.'
check "$lab/node_modules"
roam="$lab/node_modules/@earendil-works/pi-roam"
(
  cd "$roam"
  run patch -p1 -F 0 < "$base/patches/pi-roam-1.12.0.patch"
  run shasum -a 256 -c "$base/patches/patched.sha256"
  run patch -p1 -F 0 < "$base/patches/answer-scope.patch"
  run shasum -a 256 -c "$base/patches/scoped.sha256"
)
run "$tsc" -p plugin
run node "$roam/dist/pi-roam.js" plugin check plugin
for test in blocks resources plotly-figure image-blocks thing-blocks glossary-state dictionary guide; do
  echo "== tests/$test.mjs =="
  run node "tests/$test.mjs"
done

echo '== Plugin list localization =='
run node tests/plugin-list.mjs
echo '== Core only, then native fallback =='
run CORE_ONLY=1 node tests/page.mjs
run BASELINE=1 node tests/page.mjs
echo '== Glossary and images =='
run node tests/glossary.mjs
run node tests/image.mjs
echo '== Native and enhanced Mermaid =='
run BASELINE=1 node tests/diagram.mjs
if [[ ${MD_WEBKIT:-0} == 1 ]]; then
  run clang -fobjc-arc -framework Cocoa -framework WebKit tests/diagram-webkit.m -o "$lab/hover-probe"
  run MD_WEBKIT_PROBE="$lab/hover-probe" node tests/diagram.mjs
else
  run node tests/diagram.mjs
fi
echo '== File and Directory =='
run node tests/workspace.mjs
echo '== Read-only Plotly files =='
run node tests/plotly.mjs
echo '== Live Roam Thing views =='
run node tests/thing.mjs
echo '== Smart links and explicit cards =='
run node tests/links.mjs

echo '== Historical audio syntax =='
run LEGACY_AUDIO=tag node tests/audio.mjs
run LEGACY_AUDIO=image node tests/audio.mjs

# Give the streaming tests time to interact before the faux answer is committed.
worker="$roam/src/api/v1/testing/faux-model-provider/worker.ts"
grep -Fq 'fauxProvider({ provider: FAUX_PROVIDER });' "$worker" || fail 'Unexpected faux provider.'
sed -i '' 's/fauxProvider({ provider: FAUX_PROVIDER });/fauxProvider({ provider: FAUX_PROVIDER, tokensPerSecond: 11, tokenSize: {min: 2, max: 2} });/' "$worker"
echo '== Streaming transcript and audio =='
run SLOW=1 node tests/page.mjs
run SLOW=1 node tests/audio.mjs
check "$modules"
echo 'PASS: Markdown+ regression suite; stock Transcript checksums unchanged.'
