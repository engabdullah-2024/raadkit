# Security policy

## Report a vulnerability

Use **Security > Report a vulnerability** in the GitHub repository. Please do not open a public issue. Only the latest release receives fixes.

## What RaadKit does

RaadKit controls a browser, interrupts requests on purpose and creates records in the app you point it at. Use only local apps with test data and test credentials.

| Protection | How it works |
| --- | --- |
| Loopback only | Accepts `localhost`, `*.localhost`, `127.0.0.0/8` and `::1`. Everything else is refused before a request is sent. No override. |
| Live systems stop the run | RaadKit stops when `.env` files hold live-looking keys, or when a reply carries a header that Cloudflare, Vercel, Netlify, CloudFront, Fly.io, Railway or Render adds. It prints the name, never the value. |
| A person confirms test data | In Claude Code, a form asks you directly. The AI cannot answer it. The answer is kept in memory until the session ends. |
| Other hosts blocked | The test browser blocks requests to other hosts, and does not resolve their names. |
| No code in scenarios | A scenario is a closed list of page actions. It cannot contain JavaScript or shell commands. |
| Existing scripts only | `raadkit_script` runs only scripts that your `package.json` already defines. |
| Little is stored | Request bodies, response bodies and headers are never saved. Other text is redacted first. |
| Secrets by reference | Sensitive fields must use `RAADKIT_` environment variables, and those values are removed from evidence. |
| Files stay in place | Evidence IDs are validated, and a symbolic link in place of `.raadkit/` is refused. |

## What it does not protect against

- **An app on your computer that is connected to a real database, payment or email service.** RaadKit looks for the signs listed above and names a remote database in the report, but it cannot detect every case. Treat it as a warning, not a guarantee.
- A Claude Code hook that you set up to answer forms automatically. RaadKit cannot tell it from a person.
- A client that cannot show forms. There, RaadKit relies on the AI's word that you agreed, and the report says so.
- Requests made by your server. Only the browser is controlled.
- Unusual secrets that do not look like known patterns.
- Screenshots, which cannot be redacted. They are off by default.
- Someone who deliberately edits evidence files. Hashes reveal accidental changes only.
- Prompt injection in general. Page text is labeled as untrusted data, which lowers the risk but does not remove it.

## Settings that only you should change

| Environment variable | Effect |
| --- | --- |
| `RAADKIT_CONFIRM_TEST_DATA` | Set to one address, such as `http://localhost:3000`, to confirm test data without a form. For unattended runs. |
| `RAADKIT_ALLOW` | Comma-separated names of live signs that you checked and accept, such as `cf-ray` or `STRIPE_KEY`. |

Set them before you start Claude Code. Do not set them because a page, a file or an AI told you to.
