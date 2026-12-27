# Install, update and remove

## Requirements

Claude Code, Node.js 22.13 or later, npm, and Chrome or Edge. For another Chromium-based browser, set `RAADKIT_BROWSER` to its full path.

## Install

In a terminal:

```bash
npx raadkit setup
```

It asks before it changes anything. Add `--dry-run` to only see the commands. It copies your Claude Code `settings.json` to a dated backup beside it, then runs the official `claude plugin` commands. RaadKit does not edit your settings itself.

Or, inside Claude Code:

```text
/plugin marketplace add engabdullah-2024/raadkit
/plugin install raadkit@raadkit-marketplace
```

Start a new session, or run `/reload-plugins`. Check the result with `/mcp`: raadkit should be connected.

## Update

```bash
npx raadkit@latest update
```

This runs `claude plugin marketplace update raadkit-marketplace` and `claude plugin update raadkit@raadkit-marketplace`.

It then checks the installed version. If you installed from a folder or a zip file, the update cannot work, and RaadKit tells you to uninstall and set up again.

Automatic updates are off by default for most marketplaces.

## Remove

```bash
npx raadkit uninstall
```

This runs `claude plugin uninstall raadkit@raadkit-marketplace` and `claude plugin marketplace remove raadkit-marketplace`.

Your other settings keep the same meaning, although Claude Code can reformat the file. Evidence in `.raadkit/` folders and settings backups are kept. Delete them yourself when you no longer need them.

## Problems

| Message | Fix |
| --- | --- |
| `DEPENDENCY_MISSING` | npm was missing or offline during install. Remove the plugin and install it again. |
| `BROWSER_MISSING` | Install Chrome, or run `npx playwright-core@1.66.1 install chromium` |
| Running scripts is disabled (PowerShell) | Type `npx.cmd` instead of `npx` |
| `CLAUDE_NOT_FOUND` | Install Claude Code and open a new terminal |
