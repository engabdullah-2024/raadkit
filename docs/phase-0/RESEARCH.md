# RaadKit: Phase 0 Research

Date: 2026-12-23. Status: awaiting review. No product code has been written.

Labels used in all Phase 0 documents:

- **Observed**: I ran it or queried it directly, and the result is given.
- **Documented**: stated by the linked source. I did not test it.
- **Inferred**: my conclusion from the above. It could be wrong.

## 1. Main findings

1. **The flagship scenario is technically feasible.** A throwaway script reproduced the duplicate order in 20 of 20 runs, twice, with no false alarms in the control cases (section 4). *Observed.*
2. **Two of the three MVP skills enter crowded territory.** Claude Code already bundles `/verify`, and many debugging skills already use ranked hypotheses and runtime evidence. *Documented.*
3. **The clearest gap is effect-level truth in web apps**: let the real server commit the write, lose the response in the browser, let the user retry, then count what was stored. The closest tool found, Frontend Chaos, only mocks writes. *Documented for that tool; the wider gap is inferred.*
4. **Plugin packaging works from a clean configuration.** A bundled server plus an npm lockfile installed into Claude Code's cache and answered tool calls. *Observed.*
5. **Several items in the brief need changing.** The six-package layout, a pnpm lockfile in the plugin, TypeScript 7, and "MCP server initializes" are covered in section 6.

## 2. Naming

| Name | Result on 2026-12-23 | Label |
| --- | --- | --- |
| npm `raadkit` | Not in the registry (404) | Observed |
| npm `create-raadkit`, `raad`, `raad-kit`, `@raadkit/core`, `@raadkit/cli` | Not in the registry (404) | Observed |
| npm `radkit` | Taken: a Sass framework, version 0.0.5, last modified 2022 | Observed |
| GitHub `engabdullah-2024/raadkit` | Your connected account lists one repository matching "raad", `Raadi-Wadankaaga`. No `raadkit`. | Observed |
| GitHub `raadkit` as an account or organization | **Not verified.** GitHub access was limited in this session. | Not checked |

A 404 does not reserve a name, and it does not prove that npm will accept it. npm can reject names that are too close to existing ones, and `radkit` is one letter away. Only a real publish settles this.

**Similar names, no exact match found in one web search:**

- [Cisco RADKit](https://radkit.cisco.com/docs/service/service_intro.html), a product in the network support space.
- [radkit](https://docs.rs/radkit), a Rust SDK for building AI agents. This is the closest in category.
- [RadKit](https://radkit.pages.dev/), a UI component toolkit.

The risk is confusion in search and speech, mainly with Cisco. This is not a trademark search, and I am not a lawyer. I recommend keeping RaadKit, always writing it as "RaadKit", and explaining the Somali meaning early in the README. The brand is unchanged.

## 3. Reference projects

| Project | What it teaches | What RaadKit should do |
| --- | --- | --- |
| [Superpowers](https://github.com/obra/superpowers) (MIT) | Skills enforce a workflow. It injects a bootstrap at session start on hook-based agents. Skill behavior is tested in a separate evals repository. | Test skill behavior from the start. **Do not** use a session-start hook: it adds context to every session and competes with other plugins. |
| [REA](https://github.com/morluto/rea) (MIT) | One core exposed through both CLI and MCP. Setup shows a plan, asks for approval and backs up configuration. Results carry evidence and limitations. | Use the same shape: one engine, two thin surfaces. |
| [Agent Skills spec](https://agentskills.io/specification) | `name` up to 64 characters and equal to the folder name. `description` up to 1,024 characters. Body under 5,000 tokens and 500 lines recommended. References one level deep. | Our budget is stricter: 150 lines per `SKILL.md`. |
| [Claude Code plugins](https://code.claude.com/docs/en/plugins-reference) | See section 5. | |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | v2 is the stable line and is split into server and client packages. v1 gets fixes for at least six months after the July 2026 v2 release. | Build on `@modelcontextprotocol/server` v2. |

No source code, prompts or branding from these projects will be copied. If any MIT or Apache code is bundled as a dependency, its notices ship with it.

## 4. Feasibility test: lost response

Method: a local Node server with an in-memory order list, a one-button page, and real Chrome driven by `playwright-core` 1.66.1. The script intercepted `POST /orders`, forwarded it to the real server, then dropped the response. The "user" clicked again after an error. Each row ran 20 times, and the whole set ran twice with the same results.

| App variant | Fault | UI result | Orders stored | Correct? |
| --- | --- | --- | --- | --- |
| No protection | None | ok | 1 | Yes |
| No protection | Dropped **before** reaching the server | error, then ok | 1 | Yes |
| No protection | Dropped **after** the server committed | error, then ok | **2** | **No, defect reproduced** |
| Button disabled while sending | After commit | error, then ok | **2** | **No, popular fix fails** |
| Idempotency key held in memory | After commit | error, then ok | 1 | Yes |
| Idempotency key held in memory, page reloaded before retry | After commit | error, then ok | **2** | **No, partial fix fails** |
| Key persisted in `sessionStorage` | After commit | error, then ok | 1 | Yes |
| Key persisted, page reloaded before retry | After commit | error, then ok | 1 | Yes |

What this changes in the design:

- **"Before commit" and "after commit" look identical to the user.** A tool that only aborts requests never exposes this bug. RaadKit must name the two faults separately.
- **The UI alone cannot give the verdict.** Every faulty run ended with a success message. The stored count is what matters.
- **The demo should include the two failing fixes.** They show why verification matters better than one clean before-and-after.

Limits: one browser, one operating system (Linux), a trivial server, and no real database. Twenty runs per row show the mechanism is stable here. They do not establish a reliability rate for real applications.

The script is in `research/lost-response-spike.mjs`. It is throwaway validation, not a start on the implementation.

## 5. Claude Code plugin facts

| Fact | Label | Consequence |
| --- | --- | --- |
| Marketplace plugins are copied to a versioned cache. [Files outside the plugin folder are not copied.](https://code.claude.com/docs/en/plugins/loading.md) | Documented | The plugin must be self-contained. |
| Claude Code installs a plugin's npm dependencies when the plugin root has `package.json` and an npm or Bun lockfile. **`pnpm-lock.yaml` is skipped.** | Documented | Generate a separate npm lockfile for the plugin. |
| That install runs without lifecycle scripts, needs registry packages, and stops after 60 seconds. | Documented | No native modules in the MVP. |
| `playwright-core` was installed into the cache this way and loaded by the server. | Observed (2.1.357) | No custom installer is needed. |
| The server bundled to one 1.4 MB file. `playwright-core` is 14 MB on disk with no install scripts. | Observed | Bundle everything except `playwright-core`. |
| `${CLAUDE_PLUGIN_ROOT}` changes on each version. `${CLAUDE_PLUGIN_DATA}` survives updates and is deleted on final uninstall by default. | Documented | Evidence must live in the project, never in the plugin folders. |
| A top-level `bin/` folder stops [claude.ai and Cowork from installing the plugin](https://code.claude.com/docs/en/plugins-reference). | Documented | Do not ship `bin/` in the plugin. |
| Auto-update is off by default for most third-party marketplaces. | Documented | Upgrade docs must tell users to update. |
| `claude plugin install` and `uninstall` preserved an unrelated setting. Uninstall left two empty objects in `settings.json`. | Observed | "Configuration intact" must mean same meaning, not identical bytes. |
| The marketplace and manifest layout in the brief passed `claude plugin validate --strict`. | Observed | The top-level layout is valid. |
| Submitting to Anthropic's plugin directory requires a README, and an icon is recommended. | Observed in validator output | Add both. |
| [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals.md) runs cases with and without the plugin and reports the difference. It uses real model calls. | Documented | Use it instead of building an evaluation framework. |

The packaging test used a local marketplace pointing to a local Git repository. Installation from GitHub remains untested until a repository exists.

## 6. MCP protocol change

The current MCP specification, [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md), removed the `initialize` handshake. Your acceptance criterion "the MCP server initializes correctly" describes the older protocol.

Replacement criterion: Claude Code connects to the server and lists its tools, and the server also answers clients that still use the 2025-11-25 handshake. **SDK v2 does not do this by default.** *Observed with SDK 2.6.0:*

| Server entry point | 2025-11-25 client | 2026-07-28 client |
| --- | --- | --- |
| `server.connect(new StdioServerTransport())`, the common example | Works | **Fails when pinned to the new version** |
| `serveStdio(factory)` | Works | Works |

RaadKit must use `serveStdio`, and tests must pin each version. A client in automatic mode silently falls back to the old protocol and hides the problem. I did not check which version Claude Code itself negotiates.

## 7. Dependency check

Versions come from the npm registry on 2026-12-23.

| Package | Latest | License | Decision |
| --- | --- | --- | --- |
| `@modelcontextprotocol/server` | 2.6.0 | Apache-2.0 | Use |
| `playwright-core` | 1.66.1 | Apache-2.0 | Use. No bundled browser download. |
| `zod` | 4.6.7 | MIT | Use |
| `commander` | 15.1.0 | MIT | Use. Needs Node 22.12 or later. |
| `vitest` | 5.1.2 | MIT | Use (development) |
| `eslint` / `prettier` | 10.17.0 / 3.10.3 | MIT | Use (development) |
| `esbuild` | 0.28.2 | MIT | Use (development) |
| `typescript` | 7.1.2 | Apache-2.0 | **Use 6.0.x.** `typescript-eslint` 8.77.0 supports versions below 6.1.0 only. |
| `pnpm` | 12.30.1 | MIT | Use for the repository, not the plugin |
| `@clack/prompts` | 1.9.0 | MIT | **Defer.** One confirmation prompt does not justify it. |
| `ts-morph`, `better-sqlite3`, `simple-git` | n/a | MIT | Not in MVP |

**Node.js:** versions 22, 24 and 26 are [listed as LTS](https://nodejs.org/en/about/previous-releases). Support Node 22.13 and later, and test all three. As far as I know, Node 22 support ends in April 2027, so plan to drop it soon after release. I did not confirm that date.

**Browser:** launching installed Chrome through Playwright worked in testing. Windows machines normally have Edge, which Playwright can also use. If neither exists, RaadKit should explain the problem and ask before downloading Chromium.

## 8. Not verified

- GitHub availability of `raadkit` as an account or organization.
- Behavior on Windows and macOS. Everything observed here ran on Linux.
- Installation from a public GitHub marketplace.
- Whether the skills improve Claude's results. That needs the evaluations in Milestone 5.
- Competitor behavior. Except for the npm README of Frontend Chaos, competitors were assessed from search summaries of their own documentation. None were run.
- Exhaustiveness. The search was broad, not complete. "Not found" does not mean "does not exist".
