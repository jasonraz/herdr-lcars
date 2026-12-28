# herdr-lcars

**Run a crew of coding agents from a starship console.** An LCARS layout for the
[Herdr desktop app](https://herdr.dev): see who's working, who's stuck and which sub-agents belong to whom,
answer their questions, read their diffs, then commit, open the pull request and merge, all in one window.

![The crew list and the map, with the built-in demo crew](docs/hero.png)

## Try it

```sh
git clone https://github.com/jasonraz/herdr-lcars
cd herdr-lcars
./install.sh
herdr-app do layout.switch --name lcars
```

No agents running yet? Open **SETTINGS** and turn on **DEMO CREW** to fill the crew list and map with a
made-up one.

You need the Herdr desktop app, `git`, `python3`, and [`gh`](https://cli.github.com), logged in, for issues and
pull requests. `install.sh` also adds [keyboard shortcuts](docs/manual.md#files-and-keyboard) and a
[subagent hook](#showing-sub-agents) to your Claude Code settings.

## One window

| | |
|---|---|
| **Map** | A card per project, sub-agents under their parents. Circles spin while working, pulse when they need you and breathe when done. |
| **Wall** | The end of every agent's screen side by side, those waiting for you first. |
| **Board** | GitHub issues by their project State, or from To do to Merged, with a queue and optional autopilot. |
| **Timeline** | Who did what, and who waited for you. |

## What you can do from the console

**Run agents**
- Start one in this checkout, or in a new worktree with a branch of its own.
- Answer the one that waits: its live terminal opens over what you're doing.
- Message one or several at once.
- Sort the crew, including by the one you used last, or drag it into your own order. Every other list follows.
- Get back to a plain terminal: those with no agent are listed under **SHELLS**.
- Press **While you were away** to see who finished and who asked for you.

**Trust the work**
- Click a line of a diff to comment on it, and send the comments to an agent.
- Run your check command on an agent's work, by hand or each time one finishes.
- Have a second agent review the first, and send back only the findings you tick.

**Edit files**
- Press a file under **FILES** to edit it in a modal, with syntax colors, and save it.

**Ship it**
- Stage files or single hunks, commit, stash, switch, pull, push and merge.
- Open a pull request, follow its checks, comment, approve and merge it.
- See recent commits and clean up worktrees.

**Make it yours**

![Classic, Nemesis, Lower Decks and Red Alert](docs/looks.png)

## Showing sub-agents

Both kinds appear indented under their agent in the crew list and beneath it on the map.

- **Claude Code's own subagents** (the Agent tool): nothing to do after `./install.sh`, which adds a hook to
  `~/.claude/settings.json`. Press one to go to the agent that launched it.
- **Agents with a terminal of their own:** ask an agent to start a helper with `hc run`. Press one to peek at its screen.

Only agents running inside Herdr on this computer are seen. [More in the manual](docs/manual.md#subagents).

## What it won't do

- Send a message into an agent that's waiting for an answer: text could approve something.
- Hand an outside author's issue to an agent before you've read and approved it.
- Push, open a pull request or merge without your press.
- Force-push, or pull anything but a fast-forward.
- Save over a file that changed on disk after you opened it.
- Run a repository's git filters and hooks before you trust it.
- Phone home. It has no server and no tracking; it talks to your Git remotes and GitHub.

## Status

Early. The panels render and the logic has tests, but several actions, including worktree setup, pull request
approval and merge, autopilot and the file editor, have had little or no hands-on testing. Try them on something you can afford
to redo.

## More

**[The manual](docs/manual.md)** covers every panel, the shortcuts, the limits and how to remove it.

## License

[MIT](LICENSE), except `mods/lcars-changes` and `mods/lcars-files`, which are modified copies of the Herdr app's own `changes` and
`files` mods, used under the
[Apache License 2.0](mods/lcars-changes/LICENSE).

A fan project. It is not affiliated with or endorsed by Herdr or the owners of Star Trek.
