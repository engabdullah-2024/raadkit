<p align="center"><img src="plugins/raadkit/.claude-plugin/icon.png" width="96" alt="RaadKit logo: a trail leading to a ring"></p>

# RaadKit

<p align="center">
<a href="https://www.npmjs.com/package/raadkit"><img src="https://img.shields.io/npm/v/raadkit?label=npm&color=0A0A0B" alt="npm version"></a>
<a href="https://github.com/engabdullah-2024/raadkit/actions/workflows/ci.yml"><img src="https://github.com/engabdullah-2024/raadkit/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
<a href="LICENSE"><img src="https://img.shields.io/npm/l/raadkit?label=license&color=0A0A0B" alt="Apache-2.0 license"></a>
<a href="https://socket.dev/npm/package/raadkit"><img src="https://badge.socket.dev/npm/package/raadkit/0.1.0" alt="Socket score for version 0.1.0"></a>
<a href="https://github.com/engabdullah-2024/raadkit/actions"><img src="https://img.shields.io/badge/tested%20on-Windows%20%7C%20macOS%20%7C%20Linux-0A0A0B" alt="Tested on Windows, macOS and Linux"></a>
</p>

<!-- Add this badge above once npm has download numbers for raadkit:
<a href="https://www.npmjs.com/package/raadkit"><img src="https://img.shields.io/npm/dm/raadkit?label=downloads&color=0A0A0B" alt="npm downloads per month"></a>
-->

**Trace the cause. Test the consequences.**

RaadKit is a Claude Code plugin that finds out what your web app really **stores** when a response is lost, a user retries, or a form is submitted twice.

[Website](https://raadkit.engabdalla.dev) | [npm](https://www.npmjs.com/package/raadkit) | [Docs](https://raadkit.engabdalla.dev/docs) | [First real bug it found](https://raadkit.engabdalla.dev/results)

```text
$ pnpm demo
Stored orders after one checkout. The correct answer is always 1.

version          lost-response     lost-request      double-submit     reload-and-retry
unprotected      FAIL (2)          PASS (1)          FAIL (2)          FAIL (2)
disabled-button  FAIL (2)          PASS (1)          PASS (1)          FAIL (2)
memory-key       PASS (1)          PASS (1)          PASS (1)          FAIL (2)
persisted-key    PASS (1)          PASS (1)          PASS (1)          PASS (1)
```

In every failing case above, the customer saw "Order confirmed". Two common fixes, disabling the button and keeping a key in memory, still allow duplicates.

> **Status:** 0.1.1, an early release. The automated tests pass on Windows, macOS and Linux.

## Install

You need [Claude Code](https://code.claude.com/docs), Node.js 22.13 or later, and Chrome or Edge. In your terminal, run:

```bash
npx raadkit setup
```

It backs up your Claude Code settings, then installs the plugin. To stay inside Claude Code, these two lines install the same thing:

```text
/plugin marketplace add engabdullah-2024/raadkit
/plugin install raadkit@raadkit-marketplace
```

Start a new Claude Code session, then type `/mcp`. raadkit should be connected. See [installing, updating and removing](docs/install.md).

To see the bug first, without installing anything into Claude Code:

```bash
npx raadkit demo
```

## Use

Start your app locally with test data, then ask in your own words or use a command.

| Command | Question it answers |
| --- | --- |
| `/raadkit:simulate` | What happens when the network or the user misbehaves? |
| `/raadkit:why` | What causes it? Runs that differ in one thing are compared. |
| `/raadkit:prove` | Which requirements are proven, failed or not verified? |

```text
> Could my checkout charge someone twice? It runs on localhost:3000.
```

Claude reads your code, asks you to confirm test data, writes a scenario and runs it in a real browser. Reports are saved in `.raadkit/`, which Git ignores.

## Why trust the result

- **Your real server handles the write.** RaadKit drops the response on the way back, then counts what was stored.
- **It keeps watching.** The count is taken only after no matching request was sent for 3 seconds, so a retry in the background is not missed. You can make it wait longer.
- **A control run comes first.** If the normal flow is broken, the result is BLOCKED, not FAIL.
- **The model cannot award a PASS.** Code rejects any verdict that does not cite evidence collected by the tool, for the current version of your code.
- **A build never proves behavior.** Build and test results support only claims about building and testing.

## A retry or a second order?

RaadKit never guesses what a customer meant. It submits one checkout, drops the reply, and makes the retry itself. So it knows that the two requests are one order, and that two stored records are a defect.

It does not check the opposite mistake yet: an app that refuses a second order the customer really wants. Such an app can pass all four scenarios. Until RaadKit can test this, place the same order twice by hand and count two.

## In CI

Each run saves a reusable `scenario.json`. Run it again without Claude:

```bash
npx raadkit run checkout.json --scenario all --confirm-test-data
```

Exit codes: `0` pass, `1` fail, `2` could not decide. See the [scenario format](docs/scenarios.md).

## Security and transparency

[Socket](https://socket.dev/npm/package/raadkit), an independent scanner for npm packages, gave RaadKit 0.1.0 a score of 100 out of 100 in all five categories: supply chain security, vulnerability, quality, maintenance and license. Checked on 24 December 2026. The live report can change.

RaadKit has no telemetry and refuses to test anything that is not on your own computer. [SECURITY.md](SECURITY.md) lists each protection, what it does not cover, and how to report a problem.

## Limitations

- **Loopback only.** Staging and production are refused, with no override.
- **RaadKit cannot tell what your local app is connected to.** If it uses a production database or a live payment provider, a run creates real records there.
- Your app needs a GET endpoint that returns the stored records.
- Forms must submit with `fetch` or XHR, not a full page load.
- A second order that the customer really wants is not tested yet. An app that refuses it can still pass.
- Simultaneous requests from several users are not tested yet.
- RaadKit has no server or telemetry. Summaries that Claude reads do go to your model provider, like the rest of your conversation.
- Whether RaadKit improves Claude's answers has **not been measured yet**. See [evaluation](docs/evaluation.md).

## Run from source

```bash
pnpm install
pnpm build
pnpm demo
claude --plugin-dir ./plugins/raadkit
```

For the last command, run `npm install` inside `plugins/raadkit` first.

## Name

*Raad* is Somali for a trace, trail or footprint. RaadKit is not related to Cisco RADKit or to other projects with similar names.

Created by [Eng Abdalla Ali](https://github.com/engabdullah-2024). [Apache-2.0](LICENSE). [Contributing](CONTRIBUTING.md). [Security](SECURITY.md).
