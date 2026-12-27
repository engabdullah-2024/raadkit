---
name: why
description: Finds the cause of a web app defect by comparing runs that differ in one condition, then checks the smallest fix against the same scenario. Use when a RaadKit run failed, or when the user asks why records are duplicated, missing or inconsistent after a retry, timeout, double click or reload.
license: Apache-2.0
---

# Causal debugging

Find the cause by changing **one thing at a time** and comparing stored results. Never present a guess as a cause.

This skill suits defects that show up in stored data after a browser action. For anything else, such as a crash with a clear stack trace, use a general debugging approach and say that RaadKit is not collecting the evidence.

## 1. Reproduce

Use an existing failing run, or follow the `simulate` skill, including its test-data question. If it does not fail in 5 trials, record the hypothesis as `unresolved`, list what you tried, and stop.

## 2. List possible causes

Write 2 to 4 hypotheses. For each, name a run that would come out **differently** if it were wrong. Put the most likely first. Drop any that cannot be tested, and say so.

## 3. Test with contrast runs

Change only the scenario, or only the code. Keep every other field the same.

| Pair | What it isolates |
| --- | --- |
| `lost-response` and `lost-request` | Whether the server had already saved the data |
| `lost-response` and `reload-and-retry` | Whether protection is lost on reload |
| `lost-response` and `double-submit` | Late retry or two requests at once |
| `error-after-save` and `server-error` | Whether a 5xx is safe to retry |
| The same scenario before and after a fix | Whether that code matters |

Read the request history in the result. `key-not-seen` means RaadKit recognised no idempotency key in the headers or the body. The key may have another name, so check the code before you call it missing. Two different `key=` values mean the retry looked like a new action to the server. `before-submit` marks requests that were never disturbed.

## 4. Connect it to code

Read the client submit handler and the server write path. Cite file and line for each step in the chain:

*trigger → what the server did → what the client saw → what the retry sent → what was stored*

## 5. Record

Call `raadkit_record` with `type: "hypothesis"` for each one:

- `supported`: needs one failing and one passing run that differ in one thing
- `eliminated`: cite the run that contradicts it
- `unresolved`: say what is missing

If a record is rejected, collect the missing evidence. Do not reword the claim to get past the check.

## 6. Fix and verify

Propose the smallest fix and explain it. Apply it only if the user asked for a fix or agrees. Restart the app, because RaadKit cannot tell whether old code is still running. Then run `lost-response`, `lost-request`, `double-submit`, `reload-and-retry` and `order-again` in one call: a fix for one often leaves another open, and a fix that is too strict refuses real second orders. See [common fixes and how they fail](references/fixes.md).

## Report

Separate these three clearly: **confirmed** (with run IDs), **likely** (reasoning only) and **unknown**.

## Example

> Two orders after a retry: `lost-response` fails and `lost-request` passes on the same code, so the duplicate depends on the first order already being saved. The history shows `key-not-seen` on both requests, and the client code sends none (`checkout.js:41`), and the server inserts without checking (`orders.js:18`).
