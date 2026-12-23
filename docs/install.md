# Install, update and remove

## Requirements

Claude Code, Node.js 22.13 or later, npm, and Chrome or Edge. For another Chromium-based browser, set `RAADKIT_BROWSER` to its full path.

## Install

In Claude Code:

```text
/plugin marketplace add engabdullah-2024/raadkit
/plugin install raadkit@raadkit-marketplace
```

After the npm release, you can also use a terminal: `npx raadkit setup`. Add `--dry-run` to see the commands first. It copies your Claude Code `settings.json` to a dated backup beside it, then runs the official `claude plugin` commands. RaadKit does not edit your settings itself.

Start a new session, or run `/reload-plugins`. Check the result with `/mcp`: raadkit should be connected.

## Update

In a terminal:

```bash
claude plugin marketplace update raadkit-marketplace
claude plugin update raadkit@raadkit-marketplace
```

Automatic updates are off by default for most marketplaces.

## Remove

In a terminal:

```bash
claude plugin uninstall raadkit@raadkit-marketplace
claude plugin marketplace remove raadkit-marketplace
```

Your other settings keep the same meaning, although Claude Code can reformat the file. Evidence in `.raadkit/` folders and settings backups are kept. Delete them yourself when you no longer need them.

## Problems

| Message | Fix |
| --- | --- |
| `DEPENDENCY_MISSING` | npm was missing or offline during install. Remove the plugin and install it again. |
| `BROWSER_MISSING` | Install Chrome, or run `npx playwright-core@1.66.1 install chromium` |
| `CLAUDE_NOT_FOUND` | Install Claude Code and open a new terminal |
