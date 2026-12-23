# RaadKit: Roadmap and Implementation Plan

Each milestone ends with something that works from end to end. Sizes are relative effort: S, M, L. After approval, each milestone gets its own detailed task plan with tests written first.

## 0.1 MVP

```mermaid
flowchart LR
  M1[M1 Thin slice] --> M2[M2 Four scenarios]
  M2 --> M3[M3 Plugin and skills]
  M3 --> M4[M4 Install and platforms]
  M3 --> M5[M5 Evaluation]
  M4 --> M6[M6 Release candidate]
  M5 --> M6
```

### M1: Lost response, from CLI to report (M)

**Build:** repository, strict TypeScript, lint and CI; order app with all four variants; scenario schema; loopback guard; browser driver; probe; evidence record; Markdown and JSON reports; `raadkit run`.

**Exit check:**
- `raadkit run` exits 1 for the unprotected and disabled-button variants, and 0 for both key variants without reload.
- The run is BLOCKED when the baseline is broken, and UNVERIFIED when the fault pattern matches nothing.
- Non-loopback targets are refused before any request is sent.

### M2: Complete scenario set and safe evidence (M)

**Build:** `lost-request`, `double-submit` and `reload-and-retry`; redaction; stale-evidence and verdict rules; repeat runs.

**Exit check:**
- All 16 variant and scenario combinations match a table of expected results written **before** the code.
- All redaction and path tests in SECURITY.md pass.

### M3: Plugin, MCP server and three skills (L)

**Build:** four MCP tools; bundle; plugin and marketplace manifests; `simulate`, then `why`, then `prove`, each with references.

**Exit check:**
- `claude plugin validate --strict` passes.
- Claude Code connects, lists four tools and discovers three skills.
- In a real session, Claude reproduces the defect, explains it with a contrast run, applies a fix and re-runs the same scenario successfully.
- PASS without tool evidence is rejected.

### M4: Installation and platforms (M)

**Build:** `setup`, `doctor`, `status`, `update` and `uninstall`; CI on Windows, macOS and Linux; install, upgrade and removal guides.

**Exit check:**
- Clean install and removal on all three systems, with existing settings keeping the same meaning.
- Paths containing spaces and non-English characters work.
- `doctor` gives a correct fix for a missing browser, old Node version and failed dependency install.

### M5: Evaluation (M)

**Build:** 12 cases: 4 with seeded defects, 4 correct apps, and 4 prompts that should not activate RaadKit.

At three runs each, with and without the plugin, that is **72 agent runs** plus judge calls. They use your plan's limits or API credit. Start with one run per case (24 runs) to catch broken cases cheaply.

**Exit check:**
- Results are published with prompts, model version and raw output, including unfavorable ones.
- RaadKit beats the baseline on detection, false alarms and rejecting bad fixes. **If it does not, stop and reconsider before launch.**

With only 12 cases, results show direction. They are not precise rates and must not be marketed as such.

### M6: Release candidate (S)

**Build:** README with a real recording, contributing guide, changelog, notices, icon, public security policy and release checklist; package inspection.

**Exit check:** every item in your Definition of Done has linked evidence. Then **stop for your approval**. Publishing to npm, pushing a public repository and creating a release each need your explicit yes.

## After 0.1

| Version | Content | Condition |
| --- | --- | --- |
| 0.2 | Slow, offline, 5xx, expired session and empty data scenarios | Users have run 0.1 on their own apps |
| 0.3 | `challenge`: turn code assumptions into scenarios | Scenario format is stable |
| 0.4 | `impact`: choose which scenarios to re-run for a change | Enough saved scenarios exist |
| Later | `remember`, `history`, `discover`, other agents, multiple sessions | Demonstrated demand. Reconsider each against existing tools. |

## Test strategy

| Layer | Covers | Runs on |
| --- | --- | --- |
| Unit | Verdict rules, redaction, URL guard, schemas | Every commit |
| Integration | Engine against the order app in a real browser | Every commit |
| MCP protocol | Clients pinned to 2026-07-28 and 2025-11-25, error shapes | Every commit |
| Install | Clean configuration, upgrade, removal | Every pull request, three systems |
| Evaluation | Activation, accuracy, context use | Before each release |

**Definition of done for any change:** acceptance test written first and seen failing, all checks green, documentation matches behavior, and no unverified claim added.

## Risks

| Risk | Likelihood | Impact | Response |
| --- | --- | --- | --- |
| Frontend Chaos adds real writes and state checks | High | High | Ship M1 to M3 quickly, stay narrow, and lead on verdict quality |
| `prove` adds nothing over `/verify` | Medium | Medium | Measure in M5, then cut or merge |
| Claude rarely activates the skills | Medium | High | Activation cases in M5; explicit commands always work |
| Real apps have no usable probe endpoint | High | Medium | Clear guidance in 0.1; record how often it happens |
| Real apps give unstable results | Medium | High | Explicit settle conditions, repeats, and UNVERIFIED instead of guessing |
| Windows process and path problems | Medium | Medium | Windows in CI from M1 |
| Claude Code plugin rules change | Medium | Medium | Validate in CI on a schedule |
| Scope grows back to eight skills | High | High | New skills need a passed condition in the table above |

## Definition of Done: proposed wording changes

| Original | Proposed | Reason |
| --- | --- | --- |
| MCP server initializes correctly | Claude Code connects and lists all tools, and a 2025-11-25 client also works | The current protocol has no initialize step |
| Existing agent configurations remain intact | Existing settings keep the same meaning after install and removal | Claude Code itself reformats and leaves empty objects |
| The corrected application passes regression tests | The correct variant passes all four scenarios, and both ineffective fixes fail | Passing alone does not show that the test can fail |
