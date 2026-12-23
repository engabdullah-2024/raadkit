# Release checklist

Publishing needs the owner's explicit approval each time.

## Once

- [ ] Create the public repository `engabdullah-2024/raadkit`
- [ ] Turn on private vulnerability reporting
- [ ] Create a GitHub environment named `npm` with yourself as required reviewer
- [ ] Turn on two-factor authentication for npm
- [ ] Publish 0.1.0 from your own computer with `npm publish` in `packages/raadkit`. This first version has no provenance, then set up trusted publishing on npm for `release.yml`, which adds provenance to later versions

## Every release

- [ ] Version matches in `packages/raadkit/package.json`, `plugins/raadkit/package.json` and `plugin.json`
- [ ] Changelog has the date and all changes
- [ ] `pnpm run ci` and `pnpm test:install` pass
- [ ] CI is green (Windows and Linux), and the macOS workflow was run by hand and passed
- [ ] `npm pack --dry-run` in `packages/raadkit` lists only expected files
- [ ] Evaluation results are published, or the README says they are missing
- [ ] README commands and output were run again
- [ ] After the push: `RAADKIT_MARKETPLACE=engabdullah-2024/raadkit pnpm test:install` passes
- [ ] Owner approves publishing
