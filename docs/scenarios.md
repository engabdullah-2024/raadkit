# Scenario format

```json
{
  "scenario": "lost-response",
  "target": "http://localhost:3000/checkout",
  "prepare": [
    { "fill": "#email", "value": "raad-{{run}}@example.test" },
    { "select": "#size", "value": "large" },
    { "check": "#terms" }
  ],
  "submit": "button[type=submit]",
  "request": { "method": "POST", "path": "/api/orders" },
  "settled": { "success": "[data-order-confirmed]", "error": "[role=alert]" },
  "probe": { "get": "/api/orders?email=raad-{{run}}@example.test", "count": "$.orders" },
  "expect": { "delta": 1 }
}
```

| Field | Notes |
| --- | --- |
| `target` | The page with the form. Loopback only. |
| `prepare` | Actions: `fill`, `click`, `check`, `select`, `press` (with `key`), `waitFor`. |
| `submit` | Playwright selector. It must match one element. |
| `request` | The write to disturb. `*` matches one path segment, `**` matches any number. Requests sent before the submit are never disturbed. |
| `request.operation` | Optional GraphQL operation name. Use it when several mutations share one path. Queries are ignored. |
| `settled` | Elements that are visible only after success, and only after an error. |
| `settled.quietMs` | Default 3000. RaadKit keeps watching until no matching request was sent for this long, then counts. Raise it if the app retries later, for example 10000. |
| `probe.get` | Path or loopback URL. It shares the browser session's login. |
| `probe.count` | Path to a list or number: `$`, `$.orders`, `$.data.items`, `$.total`. |
| `expect.delta` | New records for one completed action. Usually 1. |
| `repeat` | 1 to 20, default 3. High confidence needs 3 matching trials. |
| `screenshots` | Default false. Screenshots cannot be redacted, so ask first. |
| `login` | Optional: `{ "url", "steps", "done" }`. Runs before every trial. |

`{{run}}` becomes a unique value in each trial.

## Passwords

Never write a password in a scenario. Use an environment variable whose name starts with `RAADKIT_`:

```json
{ "fill": "#password", "value": { "env": "RAADKIT_TEST_PASSWORD" } }
```

The user must set it before starting Claude Code. Do not ask for the value in chat.

## Reuse

Each run saves `scenario.json` beside its report. Copy it into the project to run it in CI:

`npx raadkit run checkout.json --scenario all --confirm-test-data`

## Troubleshooting

| Code | Usual cause | What to do |
| --- | --- | --- |
| `BASELINE_MISMATCH` | The normal flow does not store what you expected | Do one submit by hand. Correct `expect.delta`, the probe filter or the selectors. If the normal flow is broken, that is the finding. |
| `FAULT_NOT_TRIGGERED` | `request.path` is wrong, or the server rejected the data | Compare with the client code. Make sure the test data is valid. |
| `AMBIGUOUS_REQUEST` | One submit sends several different requests that all match | Make `request.path` narrower, or set `request.operation` for GraphQL. |
| `NEVER_QUIET` | The page keeps sending matching requests, such as polling | Same as above. |
| `SETTLE_TIMEOUT` | Wrong `settled` selectors, or the app shows no error at all | If the app is silent after a failure, report that as a finding. |
| `STEP_FAILED` | The selector matches nothing or several elements, or something covers the button | Use an id or a `data-testid`. Check what covers the button after an error. |
| `PROBE_FAILED` with a redirect | The endpoint needs login | Add `login`. |
| `PROBE_FAILED`, count keeps changing | Other activity | Filter the probe with `{{run}}`. |
| `REDIRECT_BLOCKED` | The flow leaves this computer, for example to a payment page | Use the provider's local mock, or test up to that step. |
| `BROWSER_MISSING` | No Chrome, Edge or Chromium | Ask before installing a browser. |

### Not supported yet

- Checking that a second order the customer really wants is still accepted
- Forms that submit by full page load instead of `fetch` or XHR
- Flows with several write requests that must all succeed
- Service workers, which are disabled during tests
- Streaming responses to the write request
