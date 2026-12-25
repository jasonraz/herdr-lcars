#!/usr/bin/env python3
"""Add LCARS shortcuts to Herdr's keys.json. Only free combos are taken; nothing is replaced."""
import json, os, shutil, sys

KEYS = {"f": "find", "s": "start", "m": "message", "w": "wall", "p": "map", "b": "board", "r": "reply",
        "t": "timeline", "g": "git", "e": "files", "c": "commits", "o": "trees", "k": "settings"}

path = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/.config/herdr-app/keys.json")
with open(path) as f:
    keys = json.load(f)
taken = {combo for section in keys.values() if isinstance(section, dict) for combo in section}
new = {f"ctrl-alt-{k}": f"lcars.{v}" for k, v in KEYS.items() if f"ctrl-alt-{k}" not in taken}
if new:
    shutil.copy(path, path + ".before-lcars") if not os.path.exists(path + ".before-lcars") else None
    keys.setdefault("global", {}).update(new)
    with open(path + ".new", "w") as f:
        json.dump(keys, f, indent=2)
    os.replace(path + ".new", path)
print(f"shortcuts: added {len(new)}")
