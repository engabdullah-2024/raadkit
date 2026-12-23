# RaadKit: Competitive Analysis

Date: 2026-12-23. Based on published documentation and search results. No competitor was installed or run, so capability gaps below are "not documented", not "proven absent".

## 1. Summary

No feature in the RaadKit brief is unique by itself. The defensible position is narrower:

> RaadKit tests whether a web app did the right thing **in stored state** when the network, the browser or the user misbehaves, and ties each verdict to evidence a tool collected.

Lead with `simulate`. Treat `why` and `prove` as consumers of its evidence, not as three equal products.

## 2. Closest overlap: Reality Simulation

| Tool | What it does | Difference from RaadKit |
| --- | --- | --- |
| [Frontend Chaos](https://github.com/celljuke/frontend-chaos) | Playwright-based CLI, agent skills and MCP server for frontend races, failed requests and layout. Runs on loopback apps. | **The nearest competitor.** Its README says POST, PUT, PATCH and DELETE are mocked only. It can count repeated requests but documents no check of stored state after a real write. |
| [wreck-it](https://github.com/miyannishar/wreck-it) | A skill that has your coding agent test a local app as different personas, including chaos users, then write a bug report and Playwright tests. | Agent-driven through Playwright MCP. No deterministic lost-response fault is described in the summary I read. |
| [project_KLARENT](https://github.com/N0teveryth1ng/project_KLARENT) | Browser test platform that includes an "order created but response lost" demo. | Shows the same scenario as our flagship demo. It focuses on making the *test runner* recover, not on finding defects in your app. |
| [Playwright MCP](https://playwright.dev/mcp/tools/network-mocking) and [Playwright CLI](https://playwright.dev/agent-cli/introduction) | General browser control with request mocking and offline mode. Custom code can express complex faults. | A capable agent can build our scenario by hand with these. RaadKit must be faster, repeatable and harder to misreport. |
| [agent-crashtest](https://github.com/trailofblocks/agent-crashtest), [mcp-fault](https://github.com/saeedzarbi/mcp-fault), [oncecall](https://github.com/JASHD12/oncecall) | Lost responses and duplicate effects between an **AI agent and its tools**. | Same failure, different boundary. They test agents. RaadKit tests the web app between a user and a server. |

**Frontend Chaos is a real threat.** It was first published to npm on 2026-12-21 and was already at version 0.12.1 two days later. It could add real writes at any time. Our response is to ship the narrow case well, not to match its feature list. It already registers 27 MCP tools; we should stay at four.

## 3. Causal Debugging

This category is crowded. All of these document hypothesis-driven debugging with evidence:

- [Cursor Debug Mode](https://cursor.com/docs/agent/debug-mode), built into the editor.
- Superpowers' `systematic-debugging` skill.
- Claude Code skills including [claude-code-debug-mode](https://github.com/doraemonkeys/claude-code-debug-mode), [debug-mode](https://github.com/elitecoder/debug-mode), [daneel](https://github.com/Gunther-Schulz/daneel) and [Evidence-First-Debugger](https://github.com/maroofiums/Evidence-First-Debugger).

**Implication:** a general debugging skill would join at least six existing options. `why` should specialize in failures that `simulate` can reproduce, using *contrast runs*: change one condition, keep the rest equal, and compare stored outcomes. In our test, "dropped before commit" stored one order and "dropped after commit" stored two. That pair isolates the cause without instrumenting code.

## 4. Evidence Verification

| Tool | Overlap |
| --- | --- |
| [Claude Code `/verify`](https://code.claude.com/docs/en/commands.md) (bundled) | Builds and runs the app, then observes the result instead of relying on tests or type checks. |
| Claude Code `/run` (bundled) | Launches and drives the app to see a change working. |
| Superpowers `verification-before-completion` | Requires fresh evidence before completion claims. |
| [claude-workflow-kit](https://github.com/ncoevoet/claude-workflow-kit) | Verification standards that match each type of claim to acceptable proof. |

**Implication:** `prove` must add something `/verify` does not document: a requirement-by-requirement report where the **code**, not the model, refuses a PASS without tool-collected evidence. If evaluations show no improvement over `/verify`, `prove` should be cut or merged.

## 5. Post-MVP skills

| Planned skill | Existing examples | View |
| --- | --- | --- |
| `discover` | [code-modernization](https://www.claudepluginhub.com/skills/minhthang1009-code-modernization-plugins-code-modernization/modernize-extract-rules), [extract-business-rules](https://skills.sh/dykyi-roman/awesome-claude-code/extract-business-rules) | Crowded |
| `impact` | [impact-analysis](https://skills.sh/aakash-dhar/claude-skills/impact-analysis) | Crowded. Stronger if it selects which scenarios to re-run. |
| `history` | [decision-archaeology](https://claude-plugins.dev/skills/@majiayu000/claude-skill-registry/decision-archaeology) | An existing skill has nearly the same name and purpose |
| `challenge` | Partly covered by the chaos tools above | **Best next skill.** It can turn assumptions into `simulate` scenarios. |
| `remember` | Claude Code auto memory | Consider only as stored regression scenarios, not general memory |

## 6. Measurable improvements to aim for

These are hypotheses to test, not claims to publish.

| Hypothesis | Measurement | Baseline |
| --- | --- | --- |
| Finds lost-response duplicates more often | Detection rate on seeded defects | Claude Code without RaadKit, same prompts |
| Raises fewer false alarms | False positive rate on correct apps | Same |
| Rejects ineffective fixes | Rate of wrongly approving the two failing fixes in the demo | Same, plus `/verify` |
| Uses less context | Tokens per completed investigation | Claude Code with Playwright CLI |

**Kill criterion:** if RaadKit does not beat plain Claude Code on the first three after Milestone 5, do not launch. Reconsider the product first.
