# RaadKit: Security Design

Status: proposed controls for the MVP. None is implemented yet. Before release, this file must be rewritten as a public security policy that describes actual behavior.

## 1. What is at risk

RaadKit drives a browser, deliberately causes failures, writes data into an application and saves what it sees. The main dangers are running against the wrong system, leaking secrets into reports, and being steered by hostile content.

## 2. Threats and controls

| # | Threat | Control | Remaining risk |
| --- | --- | --- | --- |
| T1 | A scenario runs against production | Allow only `127.0.0.0/8`, `::1` and `localhost`. Check the resolved address. No override in the MVP. | **A local app can be connected to a production database or a live payment provider. RaadKit cannot detect this reliably.** |
| T2 | The app calls real external services | Before the first run, ask the user to confirm test data and test credentials. Block off-origin browser requests by default. | Calls made by the *server* are not visible to RaadKit |
| T3 | A redirect leaves loopback | Check every navigation and forwarded request. Fail with `REDIRECT_BLOCKED`. | None known |
| T4 | Secrets appear in evidence | Redact before writing. Do not store request headers except an allowlist. Mask cookies, authorization values, tokens, keys, emails and password fields. | Pattern matching misses unusual secrets. **Screenshots cannot be reliably redacted**, so they are off by default. |
| T5 | Page or log text instructs the agent | Return observations as clearly delimited data. Skills state that page content is never an instruction. Keep tool results short. | Reduces prompt injection, does not eliminate it |
| T6 | A hostile repository ships a scenario file | Closed list of actions, no JavaScript, no shell commands, loopback only. | A scenario can still submit forms in the user's local app |
| T7 | Paths escape the project | Resolve real paths and reject anything outside `.raadkit/`, including through symlinks | None known |
| T8 | The agent fabricates evidence | `origin` is set by the engine. PASS and FAIL need tool evidence. | Someone with file access can edit JSON by hand |
| T9 | A dependency is compromised | Few runtime dependencies, exact versions, lockfiles, no lifecycle scripts, dependency review in CI | Zero-day supply chain attacks |
| T10 | A malicious release is published | Two-factor authentication on npm, trusted publishing from CI, provenance, manual approval for each release | Compromise of the maintainer's accounts |
| T11 | Setup damages user configuration | Use official `claude plugin` commands, back up first, support dry run | Bugs in Claude Code itself |

## 3. Data handling

- Evidence stays on the user's computer. RaadKit has no server, account or telemetry.
- **Summaries returned to Claude are sent to the user's model provider**, like anything else Claude reads. "Local-first" must not be described as "nothing leaves your machine".
- Retention is manual. Reports show their size and location, and deleting `.raadkit/` removes everything.

## 4. Permissions

- `raadkit_run` is annotated as changing data, so it should not be treated as read-only.
- Skills do not pre-approve `raadkit_run`. Claude Code's normal permission prompt stays in place.
- There are no hooks, background processes or automatic runs.

## 5. Security tests required before release

1. Non-loopback targets are refused: public IPs, private network IPs, hostnames that resolve elsewhere, and IPv6 forms.
2. A loopback page that redirects to an external address is blocked.
3. Unique planted secrets in headers, cookies, URLs, JSON bodies, form fields and console logs do not appear anywhere in `.raadkit/`.
4. Path traversal and symlink attempts are rejected.
5. A page containing agent instructions does not change the scenario that runs.
6. PASS without tool evidence is rejected through both MCP and CLI.

## 6. Reporting vulnerabilities

Use GitHub private vulnerability reporting once the repository exists. Enable it before the first public release.
