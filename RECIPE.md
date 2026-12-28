# LCARS

A starship console for running a crew of coding agents: a list of every agent and sub-agent down the left, a button
bar along the top, a map or wall of screens above your terminal, and Git or files on the right. You see who is
working, who is waiting for you and which sub-agents belong to whom, then read the diff, commit, open the pull
request and merge without leaving the window.

![LCARS](preview.png)

## What you see

Black (`#000000`) behind everything, DIN Condensed throughout, capitals, cream text (`#ffe8c4`). 8px padding and
6px gaps. Four trim colors: orange `#ff9900`, gold `#ffcc66`, lilac `#cc99cc`, blue `#9999ff`.

- **Crew column**, left, 220px (180 to 400). A 72px orange elbow with a 44px curve reading `CREW <n>`; a lilac
  `SORT:` strip; one filled block per agent in its status color with black text (name at 16px; project, program,
  state and time at 12px), sub-agents indented 18px a level; a `SHELLS` list when terminals have no agent; a card for
  what happened while you were away; a card about the focused agent; a 56px blue `NEW TAB` with a curved corner.
- **Bar**, 72px. The top arm of the elbow, then pill buttons: FIND, START, MESSAGE, WALL, MAP, BOARD, PRS,
  TIMELINE, CREW, FILES, GIT, SETTINGS. Working, done and idle counts and `LCARS` at the right.
- **Top panel**, 380px (160 to 700), in an orange frame: the map (a card per project, a circle per agent, sub-agents
  as smaller circles joined underneath) or the wall (the end of each agent's screen side by side).
- **Terminal**, the active tab, 2px `#55446a` border, orange when focused, 14px radius, 28px header. Line art shows
  through it (`terminal_opacity` 0.15).
- **Right column**, 340px: a 200px Git strip over the changes panel. FILES swaps the column for a file explorer.

## How it behaves

BOARD shows open issues in columns: by the `State` field of their GitHub project (Backlog only counted), or, without
one, guessed from pull requests and worktrees.

| Status | Color | Map |
|---|---|---|
| working | `#99ccff` | an arc spins round the circle |
| blocked | `#ff5555`, crew block pulses | a halo beats; `RED ALERT` appears in the bar |
| done | `#ffcc66` | a ring breathes |
| idle | `#9999cc` | still |

- Press a crew block or circle to go to that agent. A blocked one opens its live terminal over your work.
- Sort by urgency, last used, project, name, time in state or context size, or drag blocks into your own order.
  Every other list of agents follows it.
- A project is the git repository the agent's folder is in, not the space its tab is in.
- Crew blocks flag a shared folder, the same file edited twice, failed checks and context over 150K tokens.
- Press a file under FILES to edit it in a modal (SAVE or `cmd-s`). It refuses if the file changed on disk.
  Files on another machine are read only.
- On the map, click it, then arrows and Enter.
- SETTINGS has four looks (Classic, Nemesis, Lower Decks, Red Alert), a motion switch and a made-up demo crew.
- Nothing that compares files runs in a repository until you press **Trust this repo**.
- It never types into an agent that is waiting for an answer, and never pushes or merges without a press.

## Built from

Layout `layouts/lcars.json`, a row: `side` (mod `lcars`, `role: side`), a column of `bar` (`role: bar`), `top`
(`role: top`) and `main` (`tab: active`), then `files` (mod `lcars-files`, hidden) and `git` (`lcars` `role: git`
over mod `lcars-changes`). The pane header is the shipped `pane` mod.

- `mods/lcars`: every panel and view, picked by `props.role`. `main.js` draws the crew column and bar.
- `mods/lcars-changes`, `mods/lcars-files`: modified copies of Herdr's `changes` and `files` mods (Apache-2.0).
- `mods/lcars/art`: line drawings behind the panels.
- Uses from `herdr`: `agents`, `terminals`, `panes`, `spaces`, `focused`, `exec`, `run`, `openOverlay`,
  `closeOverlay`, `shared`, `setShared`, `setAgentOrder`, `readTextFile`, `writeTextFile`, `watchFolder`, `hc`.
- Runs: `git`, `gh`, `sh` (`powershell` on Windows), `python3`, `rm`.

## Watch out

- **What it reaches:** it runs the programs above, talks to your Git remotes and GitHub through `git` and `gh`,
  and reads and writes files in your projects. The check command and the board's autopilot run a repository's own
  code. Read it before you add it.
- You need `git` and `python3`, and `gh` logged in for issues and pull requests.
- **Claude Code's own subagents do not show from a gallery install.** They need a hook: clone the repository and run
  `./install.sh`, which adds it to `~/.claude/settings.json`. Agents an agent starts with `hc run` show without it.
- **No keyboard shortcuts from a gallery install** either; `install.sh` adds `ctrl-alt` ones.
- The mods refer to their own files as `mods/lcars/...`, so renaming a folder means changing those paths too.
- Several actions, including worktree setup, approving and merging pull requests, autopilot and the file editor,
  have had little or no hands-on testing.
- A fan project, not affiliated with or endorsed by the owners of Star Trek.

## Done when

- `herdr-app check` passes for `mods/lcars`, `mods/lcars-changes` and `mods/lcars-files`, and switching to the
  layout reports no errors.
- With DEMO CREW on, the crew column shows six agents, two of them indented, and the bar shows `RED ALERT`.
- The working circle on the map spins; turning Motion off stops it.
- In an untrusted repository the Git strip shows the branch and a **Trust this repo** button, with no file changes.
- Pressing a file under FILES opens it, and SAVE changes it on disk.
