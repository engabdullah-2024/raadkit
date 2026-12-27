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
| `settled.giveUpMs` | Default 35000. `client-timeout` only: how long RaadKit waits for the app to give up. |
| `probe.get` | Path or loopback URL that returns JSON. It shares the browser session's login. |
| `probe.count` | Path to a list or number: `$`, `$.orders`, `$.data.items`, `$.total`. |
| `probe.page`, `probe.rows` | Use these instead of `get` and `count` when no address returns JSON. See below. |
| `expect.delta` | New records for one completed action. Usually 1. |
| `expect.screen` | Default `match`: saved data with an error on the last screen is a FAIL. `any` ignores the message. |
| `expect.second` | `order-again` only. `stored`: a second order must be saved. `refused`: one is the limit, such as one account per email. |
| `repeat` | 1 to 20, default 3. High confidence needs 3 matching trials. |
| `screenshots` | Default false. Screenshots cannot be redacted, so ask first. |
| `login` | Optional: `{ "url", "steps", "done" }`. Runs before every trial. |

`{{run}}` becomes a unique value in each trial.

## Scenarios

| Name | What happens | What a correct app does |
| --- | --- | --- |
| `happy-path` | Nothing goes wrong | Stores one |
| `lost-response` | The server saves, the reply is lost, the user retries | Stores one |
| `lost-request` | The request never arrives, the user retries | Stores one |
| `double-submit` | The user double-clicks | Stores one |
| `reload-and-retry` | The reply is lost, the user reloads and submits again | Stores one |
| `slow-response` | The reply takes 3 seconds, and the user clicks again after 1 | Stores one |
| `client-timeout` | The server saves, no reply ever comes, the app gives up, the user retries | Stores one |
| `server-error` | The user gets a simulated 503, nothing is saved, the user retries | Stores one |
| `error-after-save` | The server saves, the user gets a simulated 500 and retries | Stores one |
| `offline-reconnect` | The connection is gone for 2.5 seconds during the submit, then returns | Stores one |
| `order-again` | The user completes one order, then places the same one again on purpose | Stores two |

In every scenario the last screen must also be true. Data that was saved with an error on the screen is a FAIL, and so is a success message for data that was not saved.

## Count rows on a page

When no address returns the records as JSON, point RaadKit at a page that lists them, such as "My orders":

```json
"probe": { "page": "/my-orders?email=raad-{{run}}@example.test", "rows": "[data-order]", "ready": "#list-loaded" }
```

`rows` matches one element per record. Put `{{run}}` in `page`, or in `text` to count only rows that contain it. `ready` is an element that is visible once the list has loaded. A page that shows 20 rows at a time can hide records, so filter it.

## Speed

Scenarios in one command or one tool call share a browser and a control run. Trials run three at a time when `probe` uses `{{run}}` and there is no `login`. If such trials do not go well, they are repeated one at a time, and only the repeat counts.

## Passwords

Never write a password in a scenario. Use an environment variable whose name starts with `RAADKIT_`:

```json
{ "fill": "#password", "value": { "env": "RAADKIT_TEST_PASSWORD" } }
```

The user must set it before starting Claude Code. Do not ask for the value in chat.

## Reuse

Each run saves `scenario.json` beside its report. Copy it into the project to run it in CI:

`npx raadkit run checkout.json --scenario all --confirm-test-data`
