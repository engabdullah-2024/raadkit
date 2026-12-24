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
