# RaadKit: Technical Architecture

Status: proposed. Decisions and rejected alternatives are in DESIGN-DECISIONS.md.

## 1. Overview

One engine with two thin surfaces. The skills tell Claude *when and why*. The engine decides *what happened*.

```mermaid
flowchart LR
  Dev[Developer] --> CC[Claude Code]
  CC -->|loads| SK[Skills: simulate, why, prove]
  CC -->|stdio| MCP[MCP server: 4 tools]
  Dev --> CLI[raadkit CLI]
  MCP --> ENG[Engine]
  CLI --> ENG
  ENG --> BR[Browser driver]
  ENG --> EV[Evidence store]
  BR -->|faults injected here| APP[Local app on loopback]
  ENG -->|state probe, HTTP GET| APP
  EV --> FS[(.raadkit/ in the project)]
```

**Core rule: the model never writes its own proof.** Every evidence record has an `origin` of `tool` or `agent`. The engine sets `tool` only for observations it collected itself. It rejects PASS and FAIL verdicts that do not cite at least one `tool` record.

## 2. Repository layout

```text
raadkit/
├── .claude-plugin/marketplace.json
├── plugins/raadkit/              # what users install
│   ├── .claude-plugin/
│   │   ├── plugin.json
│   │   └── icon.png
│   ├── .mcp.json
│   ├── skills/{simulate,why,prove}/
│   │   ├── SKILL.md
│   │   └── references/
│   ├── evals/                    # claude plugin eval cases
│   ├── dist/server.mjs           # generated bundle, committed
│   ├── package.json              # playwright-core only
│   ├── package-lock.json         # npm lockfile, required by Claude Code
│   ├── README.md
│   └── THIRD_PARTY_NOTICES.md
├── packages/raadkit/             # the one npm package
│   └── src/
│       ├── engine/               # scenarios, runner, verdict rules
│       ├── browser/              # the only folder importing Playwright
│       ├── evidence/             # schema, store, redaction, reports
│       ├── mcp/                  # tool definitions
│       └── cli/                  # commands
├── fixtures/order-app/           # demo with four variants
├── tests/
├── docs/
└── .github/workflows/
```

Changes from the brief:

- **One package instead of six.** `core`, `browser`, `evidence` and `shared` have no separate consumers or release cycles. Folder boundaries with a lint rule give the same separation without six manifests. Split later if someone needs a part on its own.
- **A committed bundle.** Claude Code copies only the plugin folder, so it cannot reach `packages/`. CI rebuilds the bundle and fails if the committed copy differs.
- **Evals move inside the plugin folder.** `claude plugin eval` accepts only a directory below the plugin root. Users therefore receive these small files too.

## 3. Packaging

`.mcp.json`:

```json
{
  "mcpServers": {
    "raadkit": {
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/dist/server.mjs"]
    }
  }
}
```

This arrangement was tested from a clean configuration (RESEARCH.md, section 5). If the dependency install fails, the server must still start and report the missing package through `raadkit_check`. For that reason `playwright-core` is loaded only when a scenario runs.

## 4. MCP tools

| Tool | Input | Output | Side effects |
| --- | --- | --- | --- |
| `raadkit_check` | Optional target URL | Node, browser, target and probe readiness, each with a fix | One GET to the target, when given |
| `raadkit_run` | Scenario specification | Run ID, verdict, short comparison, evidence paths | **Changes data in the target app** |
| `raadkit_record` | Claim, status, evidence IDs, notes | Accepted record, or a rejection with the rule broken | Writes evidence |
| `raadkit_report` | Run or record IDs, format | Report path and summary | Writes a report |

Reports and evidence are returned as paths plus a summary. Full logs and page snapshots never go straight into context.

Errors use one shape: `{ code, message, fix }`. Initial codes: `TARGET_NOT_LOOPBACK`, `TARGET_UNREACHABLE`, `REDIRECT_BLOCKED`, `PROBE_FAILED`, `BASELINE_MISMATCH`, `FAULT_NOT_TRIGGERED`, `BROWSER_MISSING`, `EVIDENCE_REQUIRED`.

## 5. Scenario specification

Claude writes this after reading the app. A project can save it for reuse and CI.

```json
{
  "schema": "raadkit/scenario@1",
  "scenario": "lost-response",
  "target": "http://127.0.0.1:3000/checkout",
  "steps": [
    { "fill": "#email", "value": "test@example.test" },
    { "click": "button[type=submit]", "as": "submit" }
  ],
  "fault": { "method": "POST", "path": "/api/orders" },
  "settled": { "anyVisible": ["[role=alert]", "[data-order-confirmed]"] },
  "retry": "submit",
  "probe": { "get": "/api/orders?email=test@example.test", "count": "$.orders" },
  "expect": { "delta": 1 }
}
```

- Steps are a closed list of actions. There is no field for arbitrary JavaScript.
- The probe measures **change**, not a total, so existing data does not break it.
- An app with no suitable GET endpoint cannot get a stored-state verdict in the MVP. The skill may propose a development-only endpoint, and the user decides.

## 6. Run lifecycle

```mermaid
stateDiagram-v2
  [*] --> Preflight
  Preflight --> Blocked: unsafe or unreachable
  Preflight --> Baseline
  Baseline --> Blocked: baseline not as expected
  Baseline --> Faulted: fresh browser context
  Faulted --> Inconclusive: fault never triggered
  Faulted --> Compare
  Compare --> Pass: change matches expectation
  Compare --> Fail: change differs
  Pass --> Cleanup
  Fail --> Cleanup
  Inconclusive --> Cleanup
  Cleanup --> [*]
  Blocked --> [*]
```

"Inconclusive" is reported as UNVERIFIED. This stops a wrong URL pattern from looking like a pass.

**Restoring state:** a fresh browser context resets cookies, storage and cache. RaadKit cannot generally undo writes in your server. A project may declare a reset endpoint. Otherwise the report states that test records remain and lists what was created, as far as the probe shows.

### Lost response in detail

```mermaid
sequenceDiagram
  participant U as Scripted user
  participant B as Browser
  participant R as RaadKit
  participant S as Local server
  R->>S: Probe: count = n
  U->>B: Submit
  B->>R: POST intercepted
  R->>S: Forward POST
  S-->>R: 201 Created
  R--xB: Connection reset
  B-->>U: Error shown
  U->>B: Retry
  B->>S: POST passes through
  S-->>B: 201 Created
  R->>S: Probe: count = n + 2
  Note over R: Expected a change of 1. Verdict: FAIL
```

## 7. Evidence model

```mermaid
erDiagram
  RUN ||--o{ EVIDENCE : produces
  VERDICT }o--o{ EVIDENCE : cites
  RUN {
    string id
    string projectId
    string commit
    string worktreeHash
    string scenario
    string toolVersion
    string environment
    datetime startedAt
  }
  EVIDENCE {
    string id
    string origin
    string method
    string expected
    string observed
    string artifactPath
    string sha256
    datetime at
  }
  VERDICT {
    string id
    string claim
    string status
    string confidence
    string basis
    string limitations
  }
```

**Verdict rules, enforced in code:**

1. PASS and FAIL need at least one `tool` evidence record for the current code state.
2. Code state means the commit plus a hash of uncommitted changes, because a fix is usually tested before it is committed.
3. Evidence from another code state is marked stale and cannot support PASS.
4. Build, type-check and test output can support only claims of that same kind.
5. Confidence is `high`, `medium` or `low` with a written basis. No percentages, because there is no calibration data behind them.

| Confidence | Basis |
| --- | --- |
| High | Repeated runs agree, and a contrast run isolates the condition |
| Medium | Observed directly, without repetition or contrast |
| Low | Indirect support, such as logs only |

**Limit:** hashes reveal accidental changes. They do not stop someone who can edit the whole folder. Reports are honest records, not signed attestations.

**Storage:** `.raadkit/runs/<id>/` in the project, with `run.json`, `report.md`, `report.json` and artifacts. RaadKit suggests adding it to `.gitignore` and asks before editing the file.

## 8. Skills

Each `SKILL.md` contains activation conditions, phases, stop conditions, evidence rules and one example. Scenario details and troubleshooting live in `references/`, one level deep.

To cooperate with other plugins, RaadKit has no hooks, no session-start injection and no instructions to override other skills. If Superpowers or `/verify` is in use, RaadKit supplies evidence to that workflow.

## 9. CLI

| Command | Behavior |
| --- | --- |
| `setup` | Shows the plan, then runs the official `claude plugin` commands. Supports `--dry-run`. |
| `doctor` | Runs the same checks as `raadkit_check` |
| `status` | Shows installed plugin version and recent runs |
| `update` | Calls `claude plugin update` |
| `uninstall` | Calls `claude plugin uninstall`. Never deletes project evidence. |
| `run <file>` | Runs a saved scenario. Exit codes: 0 pass, 1 fail, 2 blocked or unverified. |

`run` is an addition to your list. It gives CI support and engine tests at little cost.

The CLI does not edit Claude Code's settings directly. It copies the settings file to a backup first and prints the location, then lets Claude Code make its own changes. A bug in our JSON editing therefore cannot damage a user's configuration.

## 10. Extension points

A new scenario is one file implementing a small interface, plus a fixture that fails and one that passes. Later skills reuse the evidence store. No plugin system, event bus or dependency injection will be added until two real cases need it.
