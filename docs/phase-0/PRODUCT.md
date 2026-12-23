# RaadKit: Product and MVP Specification

Trace the cause. Test the consequences.

## 1. Problem

AI coding agents often report that software works because it builds or because a test passed. The failures that hurt users happen in between: a response is lost after the server has saved the order, the user retries, and a second order appears. The screen says "success" both times.

## 2. Users

| User | Need |
| --- | --- |
| Web developer using Claude Code | Find reliability defects before users do |
| Reviewer or tech lead | See what was tested, what was not, and the evidence |
| Open-source contributor | Add a scenario without learning the whole codebase |

First audience: developers of web apps that submit orders, payments, bookings or registrations, running locally.

## 3. MVP scope

### Must have

| ID | Story | Acceptance criteria |
| --- | --- | --- |
| M1 | As a developer, I want to simulate a lost response, so I can see whether a retry duplicates data. | **Given** a loopback app and a state probe, **when** the scenario runs, **then** the real write reaches the server, the response is dropped, the retry runs, and the report shows stored state before and after. |
| M2 | As a developer, I want a control run, so I can trust that the fault caused the result. | **Given** any scenario, **when** it runs, **then** a no-fault baseline runs first. If the baseline does not match expectations, the result is BLOCKED, never FAIL. |
| M3 | As a developer, I want the cause explained, so I can fix the right thing. | **Given** a reproduced failure, **when** I use `why`, **then** each hypothesis is marked supported, eliminated or unresolved, and links to the runs that decided it. |
| M4 | As a reviewer, I want each requirement given a status, so I know what is proven. | **Given** a list of requirements, **when** I use `prove`, **then** each gets one of six statuses, and the engine rejects PASS without tool-collected evidence. |
| M5 | As a developer, I want a report without secrets, so I can share it. | **Given** planted secrets in headers, cookies, bodies and URLs, **when** a report is written, **then** none of the planted values appear in it. |
| M6 | As a developer, I want to install with two commands, and remove it cleanly. | **Given** existing plugins and settings, **when** I install and uninstall, **then** those settings keep the same meaning. |
| M7 | As a developer, I want to be refused on unsafe targets. | **Given** a non-loopback URL, **when** a scenario is requested, **then** it is refused before any request is sent. |

### MVP scenarios

Four scenarios, chosen because they share one mechanism and can be checked against stored state:

| Scenario | Fault | Question answered |
| --- | --- | --- |
| `lost-response` | Response dropped after the server handles the request | Does a retry duplicate the effect? |
| `lost-request` | Request dropped before the server sees it | Can the user recover? Also serves as a contrast run. |
| `double-submit` | Two rapid clicks | Is the effect applied once? |
| `reload-and-retry` | Response lost, page reloaded, user retries | Does protection survive a refresh? |

### Should have (0.2)

Slow and delayed responses, offline periods, 5xx responses, session expiry, and empty datasets.

### Later

Multiple sessions, concurrent updates, and interrupted multi-step workflows. These need server-side coordination and more design.

### Out of scope for MVP

- The other five skills.
- Agents other than Claude Code.
- Remote, staging or production targets, with no override flag.
- Direct database connections. State is read over HTTP.
- Native mobile, desktop and non-web applications.
- Hosted services, accounts, telemetry and a dashboard.

## 4. The three skills

All three can be invoked by command or chosen by Claude from natural language.

### `/raadkit:simulate`
Runs a named scenario against a local app and reports expected and observed outcomes.
**Stops when** the target is not loopback, no state probe exists, the baseline fails, or the user has not confirmed that test data is safe to change.

### `/raadkit:why`
Explains a failure using contrast runs, source code and logs. It can suggest the smallest fix, then re-run the same scenario against it.
**Stops when** the failure cannot be reproduced after an agreed number of attempts. It then reports what was tried and labels the cause *unresolved*.

### `/raadkit:prove`
Maps requirements to evidence and gives each a status.
**Stops when** requirements are too vague to test. It asks for clarification instead of inventing criteria.

### Statuses

| Status | Meaning |
| --- | --- |
| PASS | Tool-collected evidence shows the requirement is met |
| FAIL | Tool-collected evidence shows it is not met |
| PARTIAL | Some criteria are met, and the report names the rest |
| BLOCKED | Verification was attempted but could not run |
| UNVERIFIED | Not attempted, or supported only by code reading |
| NOT_APPLICABLE | Does not apply, with a reason |

A successful build can only support a requirement about building.

## 5. Flagship demonstration

A small local order app with file-backed test data and four switchable variants:

1. **Unprotected**: creates a duplicate.
2. **Disabled button**: looks fixed, still creates a duplicate.
3. **In-memory key**: works until the page is reloaded.
4. **Persisted key with server deduplication**: correct in all four scenarios.

RaadKit must fail the first three for the right reasons and pass the fourth. This is the primary acceptance test for the release.

## 6. Non-functional requirements

| Area | Target |
| --- | --- |
| Reproduction | 20 of 20 runs per demo variant, on each supported operating system |
| Speed | One scenario with baseline under 15 seconds on the demo app |
| Context, always loaded | Under 400 tokens for all skill metadata |
| Context, per skill | `SKILL.md` under 150 lines |
| Tool results | Under 1,000 tokens by default, with paths to full evidence |
| Platforms | Windows, macOS and Linux with Node 22.13, 24 and 26 |
| Network | No outbound traffic from RaadKit during a scenario, except to the loopback target |
| Telemetry | None |

These are targets. None has been measured, except feasibility on Linux (see RESEARCH.md, section 4).

## 7. Success measures

- Demo result is correct for all 16 combinations (4 variants × 4 scenarios).
- RaadKit beats plain Claude Code on seeded defects (COMPETITIVE-ANALYSIS.md, section 6).
- Ten developers outside the project complete an install and one scenario on their own app. Record what blocked anyone who could not.
