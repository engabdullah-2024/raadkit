# Troubleshooting

| Code | Usual cause | What to do |
| --- | --- | --- |
| `BASELINE_MISMATCH` | The normal flow does not store what you expected | Do one submit by hand. Correct `expect.delta`, the probe filter or the selectors. If the normal flow is broken, that is the finding. |
| `FAULT_NOT_TRIGGERED` | `request.path` is wrong, or the server rejected the data | Compare with the client code. Make sure the test data is valid. |
| `AMBIGUOUS_REQUEST` | One submit sends several different requests that all match | Make `request.path` narrower, or set `request.operation` for GraphQL. |
| `NEVER_QUIET` | The page keeps sending matching requests, such as polling | Same as above. |
| `NO_TIMEOUT` | The app waits for ever, or longer than `settled.giveUpMs` | Raise `giveUpMs` if the app has a longer timeout. If it has none, tell the user: customers would see it wait the whole time. |
| `LIVE_SYSTEM` | A live key in `.env`, or a reply header from a hosting company | Use test settings. Only the user may accept a sign, by setting `RAADKIT_ALLOW`. |
| `NOT_CONFIRMED` | The user did not confirm the form about test data | Stop. Do not call the tool again unless the user asks. |
| `SETTLE_TIMEOUT` | Wrong `settled` selectors, or the app shows no error at all | If the app is silent after a failure, report that as a finding. |
| `STEP_FAILED` | The selector matches nothing, or several elements | Use an id or a `data-testid`. |
| `PROBE_FAILED` with a redirect | The endpoint needs login | Add `login`. |
| `PROBE_FAILED`, count keeps changing | Other activity | Filter the probe with `{{run}}`. |
| `REDIRECT_BLOCKED` | The flow leaves this computer, for example to a payment page | Use the provider's local mock, or test up to that step. |
| `BROWSER_MISSING` | No Chrome, Edge or Chromium | Ask before installing a browser. |

## Not supported yet

- Forms that submit by full page load instead of `fetch` or XHR
- Flows with several write requests that must all succeed
- Service workers, which are disabled during tests
- Streaming responses to the write request
