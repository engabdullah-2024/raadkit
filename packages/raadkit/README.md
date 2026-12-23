# RaadKit

Finds out what your local web app really stores when a response is lost, a user retries, or a form is submitted twice. This package is the command line for the RaadKit Claude Code plugin.

```bash
npx raadkit demo        # see the defect in a bundled app
npx raadkit setup       # install the Claude Code plugin
npx raadkit doctor      # check Node, browser and plugin
npx raadkit status      # installed version and recent runs
npx raadkit update      # update the plugin
npx raadkit uninstall   # remove the plugin, keep evidence
npx raadkit run checkout.json --scenario all --confirm-test-data
```

`setup`, `update` and `uninstall` accept `--dry-run`. You need Node.js 22.13 or later, and Chrome or Edge.

Runs only against apps on your own computer, and creates records in them. Use test data. No telemetry.

Documentation: https://github.com/engabdullah-2024/raadkit
