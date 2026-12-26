# herdr-lcars

An LCARS layout for the [Herdr desktop app](https://herdr.dev): run a crew of coding agents from a starship console.

```sh
./install.sh
herdr-app do layout.switch --name lcars   # ctrl-shift-l cycles back
npm test
```

## What's aboard

- **Crew:** every agent and sub-agent, those waiting for you first. A red alert opens the blocked agent's
  terminal over your work. Rows flag a shared folder, the same file edited in two worktrees, failed checks and a
  large context. A card shows the focused agent; another says what happened while you were away.
- **History and worktrees:** recent commits with authors' pictures; every worktree with its state, safe removal,
  and the files to copy and command to run in each new one.
- **Keyboard:** `install.sh` adds ctrl-alt shortcuts to `keys.json`, only on unused combos (listed in Settings).
- **Line art:** faint original schematics and star charts behind the terminals and views, drawn with OpenArt.
- **Files:** the FILES button swaps the Git column for Herdr's file explorer.
- **Sorting:** by urgency, project, name, time in state or context size, stacked in the order picked, or drag
  rows into your own order.
- **Views:** find anything, start an agent (optionally in a new worktree), message several, wall of screens,
  timeline and log, settings (four looks, demo crew, help). All are in the command palette under LCARS.
- **Top panel:** the wall or a map with a card per project, docked above your terminal; MAP and WALL swap or fold it.
- **Board:** GitHub issues. Start one, or tick several and queue them. With autopilot on, each issue gets a
  worktree and an agent, then your check command, up to three fix rounds and a second-agent review whose
  findings you choose to send back. The queue runs only while the LCARS layout is open.
- **Git:** pull (fast-forward only), push (never forced), new, switch and merge branches with a conflict
  forecast, stash list, side-by-side conflict picker, checks (on demand or when an agent finishes).
- **Pull requests:** this branch's and your review inbox: read, comment, approve, merge, create.
- **Changes:** stage files or hunks, commit what is staged, click a diff line to comment to the agent.

The check command and autopilot run code from the repository on this computer, and agents started by the
queue still ask their own permission questions.

Git runs a repository's own filters and hooks, so a repository shows only its branch until you press
**Trust this repo**. The board needs [`gh`](https://cli.github.com), logged in.

`mods/lcars-changes` is a modified copy of the Herdr app's own `changes` mod, used under the
Apache License 2.0 ([copy](mods/lcars-changes/LICENSE)). It adds the repository trust check, per-file and
per-hunk staging, diff comments and line art.

A fan project. It is not affiliated with or endorsed by Herdr or the owners of Star Trek.
