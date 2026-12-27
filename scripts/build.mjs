// Builds the npm package and the plugin. --check fails if committed plugin files are out of date.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'packages/raadkit');
const plugin = join(root, 'plugins/raadkit');
const check = process.argv.includes('--check');
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const problems = [];

/** Writes a committed file, or compares it in check mode. */
function commit(file, text) {
  const same = existsSync(file) && readFileSync(file, 'utf8').replaceAll('\r\n', '\n') === text;
  if (check && !same) problems.push(file);
  if (!check && !same) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

const bundle = (entry, extra = {}) =>
  build({
    absWorkingDir: pkgDir,
    entryPoints: [entry],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['playwright-core'],
    legalComments: 'none',
    define: { __RAADKIT_VERSION__: JSON.stringify(pkg.version) },
    logLevel: 'error',
    ...extra,
  });

const server = await bundle('src/mcp/server.ts');
const cli = await bundle('src/cli/main.ts', {
  banner: {
    js: '#!/usr/bin/env node\nimport { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
  },
});
commit(join(plugin, 'dist/server.mjs'), server.outputFiles[0].text);

const names = new Set();
for (const input of [...Object.keys(server.metafile.inputs), ...Object.keys(cli.metafile.inputs)]) {
  const found = [...input.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)].at(-1);
  if (found && found[1] !== '.pnpm') names.add(`${input.slice(0, found.index)}node_modules/${found[1]}`);
}
const sections = [...names]
  .map((dir) => {
    const at = resolve(pkgDir, dir);
    const meta = JSON.parse(readFileSync(join(at, 'package.json'), 'utf8'));
    const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license'].map((f) => join(at, f)).find(existsSync);
    if (!file) throw new Error(`No license file for ${meta.name}`);
    return `## ${meta.name} ${meta.version} (${meta.license})\n\n${readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim()}\n`;
  })
  .sort();
const notices = `# Third-party notices\n\nRaadKit bundles the packages below. It also installs playwright-core (Apache-2.0), which carries its own notices.\n\n${sections.join('\n')}`;
commit(join(plugin, 'THIRD_PARTY_NOTICES.md'), notices);
for (const file of ['LICENSE', 'SECURITY.md'])
  commit(join(plugin, file), readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n'));

mkdirSync(join(pkgDir, 'dist'), { recursive: true });
writeFileSync(join(pkgDir, 'dist/cli.mjs'), cli.outputFiles[0].text);
writeFileSync(join(pkgDir, 'THIRD_PARTY_NOTICES.md'), notices);
copyFileSync(join(root, 'LICENSE'), join(pkgDir, 'LICENSE'));

// One version everywhere, and the plugin must install the same Playwright as the tests use.
const read = (f) => JSON.parse(readFileSync(join(plugin, f), 'utf8'));
if (read('.claude-plugin/plugin.json').version !== pkg.version)
  problems.push('plugin.json version differs from packages/raadkit/package.json');
if (read('package.json').dependencies['playwright-core'] !== pkg.dependencies['playwright-core'])
  problems.push('playwright-core versions differ');

if (problems.length) {
  console.error(`Out of date:\n${problems.map((p) => `  ${p}`).join('\n')}\nRun: pnpm build`);
  process.exit(1);
}
console.log(check ? 'Committed plugin files match the source.' : `Built RaadKit ${pkg.version}.`);
