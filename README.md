# herdr-lcars

An LCARS layout for the [Herdr desktop app](https://herdr.dev): run a crew of coding agents from a starship console.

```sh
./install.sh
herdr-app do layout.switch --name lcars   # ctrl-shift-l cycles back
npm test
```

## What's aboard

- **Crew:** every agent and sub-agent, those waiting for you first. A red alert opens the blocked agent's
  terminal over your work. Active agents in one folder are marked "shared checkout".
- **Top bar:** find anything, start an agent, message several, wall of screens, GitHub issue board, timeline and log.
  All are also in the command palette under LCARS.
- **Git:** pull (fast-forward only), push (never forced), switch or merge branches, stash, pull request,
  your own check command, a second-agent review.
- **Changes:** stage files or hunks, commit what is staged, click a diff line to comment to the agent.

Git runs a repository's own filters and hooks, so a repository shows only its branch until you press
**Trust this repo**. The board needs [`gh`](https://cli.github.com), logged in.

`mods/lcars-changes` is a modified copy of the Herdr app's own `changes` mod.
