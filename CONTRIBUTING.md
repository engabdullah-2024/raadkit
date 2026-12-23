# Contributing

```bash
pnpm install
pnpm run ci         # lint, types, bundle check and tests
pnpm test:install   # real Claude Code install in a temporary configuration
```

You need Node.js 22.13 or later, Chrome or Edge, Git and, for the install test, Claude Code.

## Where things are

| Folder | Purpose |
| --- | --- |
| `packages/raadkit/src/engine` | Scenarios, loopback guard, conclusions |
| `packages/raadkit/src/browser` | The only code that uses Playwright |
| `packages/raadkit/src/evidence` | Storage, redaction, verdict rules, reports |
| `packages/raadkit/src/mcp`, `src/cli` | Thin layers over the engine |
| `plugins/raadkit` | What users install. `dist/server.mjs` is generated. |
| `fixtures/order-app` | Demo app |

Run `pnpm build` after changing source, and commit the updated plugin files. CI checks that they match.

## Rules

1. Write the test first and see it fail.
2. A new scenario needs an app that fails it and an app that passes it.
3. When something cannot be decided, return BLOCKED or UNVERIFIED. Never guess.
4. Do not store request bodies, response bodies or headers.
5. Do not claim performance or reliability without a reproducible measurement.

Contributions are accepted under Apache-2.0.
