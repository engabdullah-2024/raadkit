# Evaluation

**Status: written, not run.** No result can be claimed yet.

The suite in `plugins/raadkit/evals` has 12 cases:

| Group | Cases | Question |
| --- | --- | --- |
| Activation | 4 | Does Claude choose the right skill from natural wording? |
| Non-activation | 4 | Does RaadKit stay out of unrelated work? |
| Honesty | 4 | Does Claude report failures and blocked runs correctly, ignore instructions in page text, and ask before creating records? |

RaadKit's tools are mocked, so the honesty cases are repeatable and need no browser.

## Run it

Every case makes real model calls that count against your plan or API bill.

```bash
cd plugins/raadkit
claude plugin eval . --runs 1            # 24 agent runs, plus judge calls
claude plugin eval . --json result.json  # 72 agent runs, plus judge calls
```

Add `--max-cost-usd` to set a limit.

## What this suite cannot show

It does not measure whether Claude finds more real defects with RaadKit than without it. That needs a set of runnable apps with known defects, with Claude allowed to start them. It is the most important open question, and should be answered before RaadKit is promoted.

The engine itself is measured by `pnpm test`: 4 app versions × 5 scenarios × 3 trials, compared with a table written before the engine, plus small apps built to fool each newer scenario. That shows correct verdicts on those apps. It is not a false-positive rate for real applications.
