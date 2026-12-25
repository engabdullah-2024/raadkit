# Release checklist

Publishing needs the owner's explicit approval each time.

## Once

- [x] Create the public repository `engabdullah-2024/raadkit`
- [ ] Turn on private vulnerability reporting
- [x] Create a GitHub environment named `npm` with yourself as required reviewer
- [x] Turn on two-factor authentication for npm
- [x] Publish 0.1.0 from your own computer. This first version has no provenance
- [x] Set up trusted publishing on npm for `release.yml` (staged publishing only), which adds provenance to later versions

## Every release

- [ ] Version matches in `packages/raadkit/package.json`, `plugins/raadkit/package.json` and `plugin.json`
- [ ] Changelog has the date and all changes
- [ ] `pnpm run ci` and `pnpm test:install` pass
- [ ] CI is green (Windows and Linux), and the macOS workflow was run by hand and passed
- [ ] `npm pack --dry-run` in `packages/raadkit` lists only expected files
- [ ] Evaluation results are published, or the README says they are missing
- [ ] README commands and output were run again
- [ ] After publishing: the Socket badge and scores in the README and on the website match the new version
- [ ] After the push: `RAADKIT_MARKETPLACE=engabdullah-2024/raadkit pnpm test:install` passes
- [ ] Owner runs the Release workflow and approves it on GitHub
- [ ] Owner approves the staged version on npm with 2FA, then publishes the draft GitHub release
