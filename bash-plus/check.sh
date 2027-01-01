#!/bin/bash
set -euo pipefail
umask 077
base=$(cd "$(dirname "$0")" && pwd -P)
runtime="${PI_ROAM_APP:-/Applications/Pi Roam.app}/Contents/Resources/runtime"
tsc=$(type -P tsc) || { echo "Add tsc to PATH" >&2; exit 1; }
[[ $tsc == /* ]] || tsc="$PWD/$tsc"
lab=$(mktemp -d /private/tmp/bash-yield.XXXXXXXX)
trap 'rm -rf -- "$lab"' EXIT
mkdir "$lab"/{home,tmp,code}
echo "Preparing isolated app copy..."
cp -cR "$runtime/pi-roam/node_modules" "$lab/"
cp -R "$base/plugin" "$base/tests" "$lab/code/"
cd "$lab/code"
run() { env -i HOME="$lab/home" TMPDIR="$lab/tmp" PATH="$runtime/node/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 "$@"; }
roam=../node_modules/@earendil-works/pi-roam
run node -e 'require("node:assert/strict").equal(require(process.argv[1]).version, "1.12.0")' "$roam/package.json"
run "$tsc" -p plugin
run node "$roam/dist/pi-roam.js" plugin check plugin
echo "Stock comparison..."
run node tests/check.mjs --stock
echo "Wrapped bash: short wait, job controls and isolation..."
run node tests/check.mjs
echo "Wrapped bash: real 10s wait + 10.5s Code Mode check..."
run node tests/check.mjs --default --long-sync
