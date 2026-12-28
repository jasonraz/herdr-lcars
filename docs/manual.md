# Manual

## Crew

Every agent and sub-agent, those waiting for you first. A red alert opens the blocked agent's terminal over
your work. Rows flag a shared folder, the same file edited in two worktrees, failed checks and a large context.
A card shows the focused agent; another says what happened while you were away, and pressing it opens the timeline
with just those events. Terminals with no agent are listed under SHELLS, above NEW TAB.

Sort by urgency, last used, project, name, time in state or context size, stacked in the order picked (urgency and last used stand alone), or drag rows into
your own order. The map, wall, message, find and timeline lists follow the same order.

## Top panel

The wall of screens, or a map with a card per project, docked above your terminal. MAP and WALL swap or fold
it. A project is the repository an agent's folder is in, whichever space its tab is in. On the map, click it, then use the arrows and Enter. A circle spins while its agent works, pulses when it needs
you and breathes when it is done; Motion off in settings stills them.

## Views

Find anything, start an agent (optionally in a new worktree), message several, timeline and log, and settings
(four looks, demo crew, help). All are in the command palette under LCARS.

## Board

GitHub issues. Start one, or tick several and queue them. With autopilot on, each issue gets a worktree and an
agent, then your check command, up to three fix rounds and a second-agent review whose findings you choose to
send back. The queue runs only while the LCARS layout is open.

When the repository's issues are on a GitHub project with a `State` field, the columns follow it: TO DO (Ready for
Development, ToDo), WORKING (In Development), BLOCKED, IN REVIEW (Ready for Review), DEPLOY (Ready for Deploy,
Deployed to Dev) and DONE (Deployed to Production, Completed). Backlog is only counted, and closed issues are left
out. The board reads `State` and never changes it; `gh` needs the `read:project` scope. Without such a project the
columns are guessed from pull requests and worktrees. Each card names who the issue is assigned to; press its title to read the whole ticket with its comments. An agent is matched to an issue by its worktree's branch,
`issue/`, `feature/`, `fix/` and the like followed by the number.

The check command and autopilot run code from the repository on this computer, and agents started by the queue
still ask their own permission questions. The board needs [`gh`](https://cli.github.com), logged in.

## Git, changes and pull requests

- **Git:** pull (fast-forward only), push (never forced), new, switch and merge branches with a conflict
  forecast, stash list, side-by-side conflict picker, checks (on demand or when an agent finishes).
- **Changes:** stage files or hunks, commit what is staged, click a diff line to comment to the agent.
- **History and worktrees:** recent commits with authors' pictures; every worktree with its state, safe removal,
  and the files to copy and command to run in each new one.
- **Pull requests:** this branch's and your review inbox: read, comment, approve, merge, create.

Git runs a repository's own filters and hooks, so a repository shows only its branch until you press
**Trust this repo**.

## Files and keyboard

The FILES button swaps the Git column for a file explorer. Pressing a file opens it in a modal editor: SAVE or
`cmd-s` writes it, and it refuses if the file changed on disk since you opened it. Closing with unsaved edits keeps them
until you reopen the file (they are lost if Herdr restarts). Files over 400,000 characters and files on another
machine are read only. Git change marks show only in a repository you have trusted.

`install.sh` adds these to Herdr's `keys.json`, only on unused combos, and saves the original as
`keys.json.before-lcars`. All are `ctrl-alt` plus:

| Key | Opens | Key | Opens |
|---|---|---|---|
| F | Find | T | Timeline |
| S | Start | G | Git panel |
| M | Message | E | Files |
| W | Wall | C | Commits |
| P | Map | O | Worktrees |
| B | Board | K | Settings |
| R | Answer the waiting agent | | |

## Line art

Original schematics and star charts behind the terminals and views, made with OpenArt. To show through the
terminals, the layout sets `terminal_opacity` to 0.15 in `layouts/lcars.json`.

## Subagents

Sub-agents show indented under their agent in the crew list and as small circles beneath it on the map. There are two
kinds.

**Claude Code's own subagents** have no terminal, so `install.sh` adds a hook (`SubagentStart`, `SubagentStop`,
`SessionEnd`) to `~/.claude/settings.json`, keeping a copy of the old file as `settings.json.before-subagents`. Each
running one shows its task, type and run time; pressing it goes to its agent. It leaves the list when it finishes.

**Terminals an agent starts** with `hc run` show without any setup; pressing one peeks at its screen.

If none appear:

- Subagents already running when you ran `install.sh` are not listed. New ones are, usually without restarting the session.
- The agent has to run inside Herdr, on this computer.
- Claude Code holds back hooks in a folder you have not trusted.
- A subagent that never reports stopping is dropped after 30 minutes of silence, so one long quiet command can drop it early.
- **DEMO CREW** in Settings shows made-up sub-agents, to see how they look.

To remove the hook, delete the three entries that run `hooks/subagents.py` from `~/.claude/settings.json`. herdr-kitt and
herdr-lcars share it.

## Removing it

Switch to another layout (`ctrl-shift-l`), then delete `mods/lcars`, `mods/lcars-changes`, `mods/lcars-files` and
`layouts/lcars.json` from `~/.config/herdr-app`. The subagent hook is removed separately (see
[Subagents](#subagents)). If `keys.json.before-lcars` is there and you have not changed
your shortcuts since, copy it back over `keys.json`.

## Working on it

`npm test` runs the tests. `./install.sh` copies the mods and layout into `~/.config/herdr-app` and checks them.
