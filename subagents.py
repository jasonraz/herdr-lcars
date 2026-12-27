#!/usr/bin/env python3
"""Claude Code's built-in subagents, for the console's crew list.

As a hook (no arguments, event on stdin) it keeps one small file per running subagent.
`list` prints the running ones; `install <settings.json>` adds the hook. Shared by herdr-kitt and herdr-lcars.
"""
import glob, json, os, re, shutil, sys, time

HOME = os.environ.get("HERDR_APP_HOME") or os.path.expanduser("~/.config/herdr-app")
STATE = os.path.join(HOME, "subagents")
HOOK = os.path.join(HOME, "hooks", "subagents.py")
EVENTS = ("SubagentStart", "SubagentStop", "SessionEnd")
SAFE = re.compile(r"[A-Za-z0-9_-]+$")


def read(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def hook(event):
    terminal, name, agent = os.environ.get("HC_TERMINAL_ID", ""), event.get("hook_event_name"), str(event.get("agent_id", ""))
    if not SAFE.match(terminal):
        return  # not running under Herdr
    if name == "SessionEnd":
        for path in glob.glob(os.path.join(STATE, f"{terminal}.*.json")):
            os.remove(path)
        return
    if not SAFE.match(agent):
        return
    path = os.path.join(STATE, f"{terminal}.{agent}.json")
    if name == "SubagentStop":
        if os.path.exists(path):
            os.remove(path)
    elif name == "SubagentStart":
        # Claude Code's own record of this subagent sits beside the session's transcript
        log = os.path.join(os.path.splitext(event.get("transcript_path", ""))[0], "subagents", f"agent-{agent}")
        os.makedirs(STATE, exist_ok=True)
        with open(path + ".new", "w") as f:
            json.dump({"terminal": terminal, "id": agent, "type": str(event.get("agent_type") or "subagent"),
                       "at": int(time.time() * 1000), "log": log}, f)
        os.replace(path + ".new", path)


def running(now=None):
    now, out = now or time.time(), []
    for path in sorted(glob.glob(os.path.join(STATE, "*.json"))):
        row = read(path)
        if not row:
            continue
        log = row.pop("log", "")
        meta = read(log + ".meta.json")
        # a stop that never arrived (interrupted, crashed): finished, or silent for half an hour
        try:
            heard = os.path.getmtime(log + ".jsonl")
        except OSError:
            heard = row.get("at", 0) / 1000
        if meta.get("finished") or now - heard > 1800:
            os.remove(path)
            continue
        out.append({**row, "description": str(meta.get("description") or "")[:120]})
    return out


def install(path):
    path = os.path.realpath(path)  # write through a symlinked dotfile, not over it
    settings = {}
    if os.path.exists(path):
        with open(path) as f:
            settings = json.load(f)  # unreadable settings stop here, untouched
    command = f'python3 "{HOOK}"'
    hooks = settings.setdefault("hooks", {})
    missing = [e for e in EVENTS if not any(h.get("command") == command for g in hooks.get(e, []) for h in g.get("hooks", []))]
    for event in missing:
        hooks.setdefault(event, []).append({"hooks": [{"type": "command", "command": command, "timeout": 5}]})
    if missing:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if os.path.exists(path):
            if not os.path.exists(path + ".before-subagents"):
                shutil.copy2(path, path + ".before-subagents")
            shutil.copy2(path, path + ".new")  # keeps the file's permissions
        with open(path + ".new", "w") as f:
            json.dump(settings, f, indent=2)
        os.replace(path + ".new", path)
    print(f"subagent hook: added {len(missing)}")


if __name__ == "__main__":
    if sys.argv[1:2] == ["install"]:
        install(sys.argv[2])
    elif sys.argv[1:2] == ["list"]:
        print(json.dumps(running()))
    else:
        try:
            hook(json.load(sys.stdin))
        except Exception:
            pass  # a console's bookkeeping must never get in an agent's way
