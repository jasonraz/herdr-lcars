#!/bin/sh
# Copies the layout and mod into the Herdr app (it only reloads real files there).
set -eu
repo=$(cd "$(dirname "$0")" && pwd)
target=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
mkdir -p "$target/mods/lcars" "$target/mods/lcars-changes" "$target/layouts"
cp -R "$repo"/mods/lcars/. "$target/mods/lcars/"
cp "$repo"/mods/lcars-changes/* "$target/mods/lcars-changes/"
cp "$repo/layouts/lcars.json" "$target/layouts/"
herdr-app check "$target/mods/lcars"
herdr-app check "$target/mods/lcars-changes"
echo "Installed. Show it with: herdr-app do layout.switch --name lcars"
# Shortcuts: free ctrl-alt combos only.
python3 "$repo/keys.py" "$target/keys.json"
