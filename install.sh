#!/bin/sh
# Copies the layout and mod into the Herdr app (it only reloads real files there).
set -eu
repo=$(cd "$(dirname "$0")" && pwd)
target=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
mkdir -p "$target/mods/lcars" "$target/mods/lcars-changes" "$target/mods/lcars-files" "$target/layouts"
cp -R "$repo"/mods/lcars/. "$target/mods/lcars/"
cp "$repo"/mods/lcars-changes/* "$target/mods/lcars-changes/"
cp "$repo"/mods/lcars-files/* "$target/mods/lcars-files/"
cp "$repo/layouts/lcars.json" "$target/layouts/"
mkdir -p "$target/hooks" "$target/subagents"
cp "$repo/subagents.py" "$target/hooks/"
herdr-app check "$target/mods/lcars"
herdr-app check "$target/mods/lcars-changes"
herdr-app check "$target/mods/lcars-files"
echo "Installed. Show it with: herdr-app do layout.switch --name lcars"
# Shortcuts: free ctrl-alt combos only.
python3 "$repo/keys.py" "$target/keys.json"
# Lets the console list Claude Code's built-in subagents.
python3 "$repo/subagents.py" install "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"
