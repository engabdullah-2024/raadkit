# Common fixes and how they fail

Results from RaadKit's demo app. Confirm them on the user's app.

| Fix | `lost-response` | `double-submit` | `reload-and-retry` | Why |
| --- | --- | --- | --- | --- |
| None | Fails | Fails | Fails | Every request creates a record |
| Disable the button while sending | Fails | Passes | Fails | It is enabled again after the error |
| Idempotency key in a variable | Passes | Passes | Fails | A reload creates a new key |
| Key in `sessionStorage`, checked by the server | Passes | Passes | Passes | The retry carries the same key |

## A sound fix has two halves

1. **Client:** create one key per user intention, before the first request. Keep it until success, then delete it.
2. **Server:** store the key with the record under a **unique constraint**, in the same transaction. For a repeated key, return the original result.

## Mistakes to check for

- The server looks up the key, then inserts, without a unique constraint. Two requests at once can both pass the lookup. The demo scenarios may not expose this.
- The key is created inside the retry or the request helper, so each attempt gets a new one.
- The key is not deleted after success, so a second genuine order is swallowed.
- The same key is reused with different form data. The server should reject that.
- Duplicates are detected by email and amount. Two genuine purchases can look the same.
