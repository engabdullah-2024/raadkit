# Progress

**0.1.1 is published. 0.2.0 is built and tested on Linux, and waits for the owner's approval.** Last updated 2026-12-27.

## Definition of Done

| Item | Status | Evidence |
| --- | --- | --- |
| Claude Code can load the plugin | PASS | `pnpm test:install`, Claude Code 2.1.357 |
| Three skills are discoverable | PASS | Same, session start event |
| MCP server connects and lists its tools | PASS | Started by the installed plugin on the owner's Windows PC, where the tools were used. Both protocol versions pass in `mcp.test.ts`. |
| Demo application runs | PASS | `raadkit demo` |
| The defect is reproduced | PASS | `matrix.test.ts`, 3 of 3 trials |
| Reports contain real observations | PASS | Records are written only by the engine |
| Correct version passes, ineffective fixes fail | PASS | `matrix.test.ts`, 20 combinations |
| Installation from a clean environment | PARTIAL | Works from a local Git source. GitHub is untested until the repository exists. |
| Existing configuration keeps its meaning | PASS | `pnpm test:install` |
| Automated tests pass | PASS | 194 tests on Node 22 for 0.2.0, on Linux. Windows and macOS run in CI after the push. |
| Documentation matches behavior | PASS | README output copied from a real run |
| Release artifacts are validated | PASS | Packed npm file installed and run. Manifest passes strict and directory checks. |
| Windows | PASS | All tests pass in CI on Node 22, 24 and 26. The owner also found and fixed a real duplicate-save defect with it. |
| macOS | PASS | All tests passed in CI on Node 22, 24 and 26 for commit dcf2ae0. macOS now runs weekly and before releases, on Node 24. |
| Skills improve Claude's results | UNVERIFIED | 12 evaluation cases written, none run |

## Measured

| What | Result |
| --- | --- |
| Context added to every session by the skills | About 250 tokens, Claude Code's estimate |
| Context when a skill is used | About 610 to 750 tokens each, same source |
| MCP tool definitions | About 7,900 characters. Not included in the figures above. |
| Longest `SKILL.md` | 70 lines |

## Next

1. Try it on a larger real app and note what gets in the way.
2. Run the evaluation, starting with one run per case.
3. Build runnable defect cases to compare Claude with and without RaadKit.
4. Create the GitHub repository and get CI green on all systems.
5. Follow `docs/release-checklist.md`. Each publishing step needs the owner's approval.
