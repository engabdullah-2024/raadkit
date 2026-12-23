---
name: prove
description: Checks an implementation against its requirements one by one and reports which are proven, failed or not verified, citing collected evidence for each. Use when the user asks to prove, verify or sign off that a feature meets its requirements or acceptance criteria, or wants an evidence report for a review.
license: Apache-2.0
---

# Evidence verification

Give each requirement the status its evidence supports. A build that succeeds proves that it builds, and nothing about behavior.

## 1. List the requirements

Use the issue, specification or the user's words. Number them and split any that contain two claims. If one cannot be tested as written, ask what would count as done. Do not invent criteria.

## 2. Choose the proof

| Requirement is about | Collect with | Category |
| --- | --- | --- |
| Behavior in the browser or stored data | `raadkit_run` with `happy-path` | `runtime` |
| Retries, double clicks, reloads | `raadkit_run` with a fault scenario | `runtime` |
| Building, types, linting | `raadkit_script` | `build`, `typecheck`, `lint` |
| The automated tests passing | `raadkit_script` | `test` |

Read the script in `package.json` before you label it. `"test": "echo ok"` proves nothing.

If neither tool can check it, the status is UNVERIFIED. Put what you learned from reading the code in `notes`.

Before `raadkit_run`, ask the test-data question from the `simulate` skill. The scenario format is in that skill's references.

## 3. Collect, then record

Run everything on the current code. Then call `raadkit_record` with `type: "requirement"` for each one:

| Status | Use when |
| --- | --- |
| PASS | Every cited result passed and matches the claim |
| FAIL | A cited result shows it is not met |
| PARTIAL | Some of it is met. Name the rest in `notes`. |
| BLOCKED | You tried and something prevented it |
| UNVERIFIED | Not tested, or known only from reading code |
| NOT_APPLICABLE | Does not apply here, with the reason |

The tool rejects claims that are stronger than their evidence. If that happens, collect better evidence or lower the status. **Never reword a requirement to fit the evidence.**

## 4. Report

Call `raadkit_report`. Start your answer with the counts, then everything that is not PASS, then the path. Do not summarize a mixed result as "done" or "verified".

## Stop when

- The code changes during verification. Earlier evidence is now stale, so run it again.
- A requirement needs a remote system. Record BLOCKED.

## Example

> 5 requirements: 3 PASS, 1 FAIL, 1 UNVERIFIED.
> **FAIL**: "A customer is never charged twice". Two orders were stored after a reload (`run_…`).
> **UNVERIFIED**: "A receipt email is sent". RaadKit cannot observe email. The code calls `sendReceipt()` at `orders.js:52`.
