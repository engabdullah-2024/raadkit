# RaadKit: Design Decisions

All decisions are **proposed** until you approve them. Those marked ★ change something in your brief.

## ADR-001: Lead with simulation ★

**Context.** Debugging and verification skills are common, and Claude Code bundles `/verify`.
**Decision.** Keep all three skills, but put most effort into `simulate`. `why` and `prove` build on its evidence.
**Alternatives.** Three equal skills: spreads effort over crowded areas. Ship only `simulate`: smallest option, but loses the cause-to-proof story and your MVP definition.
**Consequences.** (+) Clear position. (−) `why` is weaker for bugs that have nothing to do with the browser or network, and must say so.

## ADR-002: One package, not six ★

**Decision.** One npm package with folder boundaries checked by lint.
**Alternatives.** Six workspace packages, as suggested: more build order, versioning and manifests, with no current consumer.
**Consequences.** (+) Faster to build and easier for contributors. (−) Splitting later takes some work.

## ADR-003: MCP server with four tools, plus a CLI

**Context.** Microsoft [suggests CLI with skills over MCP](https://github.com/mcp/microsoft/playwright-mcp) for coding agents, because large tool schemas consume context.
**Decision.** Keep MCP, limited to four tools with short results.
**Why.** It works inside the plugin without a global install, gives typed input, and lets the user approve `raadkit_run` separately from other commands. It is also in your definition of done.
**Alternatives.** CLI only: lower overhead, but needs a separate install, and a plugin `bin/` folder blocks some Claude surfaces.
**Revisit if** measured context cost is higher than an equivalent CLI flow.

## ADR-004: Verdict rules live in code

**Decision.** The engine rejects PASS or FAIL without tool-collected evidence.
**Alternatives.** Instructions in the skill only: simple, but a model can ignore them.
**Consequences.** (+) The central promise is testable. (−) Some true claims stay UNVERIFIED because RaadKit cannot collect evidence for them. That is the intended behavior.

## ADR-005: Bundle the server, let Claude Code install Playwright ★

**Decision.** Commit a bundled `server.mjs`. Declare `playwright-core` in the plugin's own `package.json` with an **npm** lockfile. pnpm remains the repository tool.
**Why.** Claude Code skips pnpm lockfiles. This arrangement was tested.
**Alternatives.** Start through `npx`: needs network access and can change versions unexpectedly. Bundle Playwright too: untested, and it adds license and path handling.
**Consequences.** (−) A generated file is in Git. CI must check that it matches the source.

## ADR-006: Use the installed browser

**Decision.** Try Chrome, then Edge, then an existing Playwright Chromium. Ask before downloading.
**Consequences.** (+) No large download for most users. (−) Browser versions vary, so each report records the exact version.

## ADR-007: Loopback only, no override ★

**Decision.** Refuse staging and remote targets in the MVP, even with a flag.
**Why.** An override will be used on the wrong system eventually, possibly by an agent.
**Consequences.** (−) Excludes teams that only have shared staging environments.

## ADR-008: Read stored state over HTTP

**Decision.** The probe is an HTTP GET plus a JSON count.
**Alternatives.** Database drivers: more power, but adds credentials, native modules and several engines. Shell commands in scenario files: flexible, but lets a hostile repository run code.
**Consequences.** (−) Some apps need a small development-only endpoint.

## ADR-009: Setup delegates to Claude Code ★

**Decision.** `npx raadkit setup` runs official `claude plugin` commands instead of editing configuration.
**Consequences.** (+) Far less risk and code. (−) It adds little over the two install commands, so documentation should present the plugin route first.

## ADR-010: TypeScript 6.0, not 7 ★

**Decision.** Use the 6.0 line with strict checking until `typescript-eslint` supports 7.
**Why.** The current linter release accepts only versions below 6.1.0.

## ADR-011: Leave out Clack ★

**Decision.** Use Commander and Node's built-in prompt. Reconsider if setup becomes interactive.

## ADR-012: No hooks

**Decision.** RaadKit does nothing until invoked by the user or chosen by Claude.
**Why.** Hooks add context and latency to every session and can conflict with other plugins.
**Consequences.** (−) Activation depends on good skill descriptions, so activation must be evaluated.

## ADR-013: MCP SDK v2, both protocol eras

**Decision.** Build on SDK v2 through `serveStdio`, not `StdioServerTransport` directly, which served only the older protocol in testing. Test with clients pinned to 2026-07-28 and 2025-11-25.
**Consequences.** The acceptance criterion changes from "initializes" to "connects and lists tools".

## ADR-014: Use Claude Code's evaluation command

**Decision.** Use `claude plugin eval` with its no-plugin baseline. Do not build a framework.
**Consequences.** (−) Runs use real model calls that count against your plan or API bill. The minimum suite in ROADMAP.md is 72 agent runs, plus judge calls. Run it before releases, not on every commit.

## Approaches considered

| Approach | Description | Result |
| --- | --- | --- |
| A | Skills only, using Playwright CLI for all browser work | Rejected. Quickest, but evidence would be whatever the model says it saw. |
| **B** | **Small deterministic engine with skills on top** | **Recommended** |
| C | Full platform as in the six-package, eight-skill brief | Rejected for MVP. Too much surface before the core idea is proven. |

## Changes made during implementation

**ADR-015: A fifth tool, `raadkit_script`.** `prove` must cover builds, types and tests, and only the tool can collect evidence. It runs scripts already defined in `package.json` and accepts no free-form commands.

**ADR-016: Code is identified by content, not commit.** Evidence stays valid when tested code is committed unchanged, and becomes stale after any edit.

**ADR-017: `.raadkit/` ignores itself.** It contains its own `.gitignore`, so RaadKit never edits the project's file.

**ADR-018: Evaluations use mocked tools.** They cover activation and honest reporting. Detection of real defects compared with plain Claude Code is still to be measured.

**ADR-019: A `happy-path` scenario.** `prove` needs a way to check normal behavior.
