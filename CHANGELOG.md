# Changelog

This project uses [semantic versioning](https://semver.org/). Before 1.0, minor versions can contain breaking changes.

## 0.1.1 (unreleased)

Corrects results. **Version 0.1.0 could report PASS for an app that stores duplicates.** Run important scenarios again after updating.

### Fixed

- The fault now hits the first matching request sent **after the submit**. In 0.1.0, a matching request sent while the page loaded, such as an analytics call to `/graphql`, used it up, and the real submit was never tested.
- RaadKit keeps watching for late writes before it counts. In 0.1.0, a retry sent a few seconds later in the background was missed. The wait is 3 seconds after the last matching request. Change it with `settled.quietMs`. The report says how long it watched.
- RaadKit waits up to 10 seconds for the submit button, instead of 3. In 0.1.0, if a message covered the button after an error or the computer was slow, the retry was skipped and the result could still be PASS. If the retry cannot be sent although the button looks usable, the result is now UNVERIFIED.
- RaadKit no longer clicks again when the app recovers by itself while the user waits. In 0.1.0 that click placed a new order and could be reported as a duplicate.
- An idempotency key sent in the request body is now recognised. In 0.1.0 it was shown as `no-key`, which could lead to wrong advice. A request without a recognised key now says `key-not-seen`.
- "The app recovered by itself" is no longer said about an app that only showed success and never sent the data again.

### Added

- `request.operation` selects one GraphQL operation. GraphQL queries are no longer treated as writes.
- Reports and docs now say what a PASS leaves out: whether a second order that the customer really wants is still accepted. Thanks to [@Kantorcodes](https://x.com/Kantorcodes) for the question that led to this.
- When one submit sends several different requests that all match, the result is BLOCKED with `AMBIGUOUS_REQUEST` instead of a guess. When matching requests never stop, it is not a PASS (`NEVER_QUIET`).

### Changed

- Each trial takes about 3 seconds longer. Set `settled.quietMs` lower only for an app that never retries in the background.
- A PASS recorded by 0.1.0 can no longer be used as proof, and reports mark it as stale. FAIL results from 0.1.0 still count.
- Scenario files from 0.1.0 work without changes.

## 0.1.0 (2026-12-23)

First version.

- Scenarios: `lost-response`, `lost-request`, `double-submit`, `reload-and-retry`, and a `happy-path` control.
- Skills: `/raadkit:simulate`, `/raadkit:why` and `/raadkit:prove`.
- MCP server with five tools, for current and older protocol versions.
- CLI: `setup`, `doctor`, `status`, `update`, `uninstall`, `run` and `demo`.
- Evidence records with verdict rules enforced in code, and Markdown and JSON reports.
- Demo order app with four versions, three of them defective.
