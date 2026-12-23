// Installs the plugin with the real claude command into an empty configuration, uses it, then removes it.
// Set RAADKIT_MARKETPLACE=owner/repo to test the published repository instead of the working tree.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(join(tmpdir(), 'raadkit install é '));
const config = join(work, 'config');
const project = join(work, 'my project');
mkdirSync(config);
mkdirSync(project);
const original = { theme: 'dark', env: { KEEP_ME: '1' }, permissions: { allow: ['Read'] } };
writeFileSync(join(config, 'settings.json'), JSON.stringify(original));

const windows = process.platform === 'win32';
const env = { ...process.env, CLAUDE_CONFIG_DIR: config };
const cli = (...args) => {
  const r = spawnSync(process.execPath, [join(root, 'packages/raadkit/dist/cli.mjs'), ...args], {
    cwd: project,
    env,
    encoding: 'utf8',
  });
  console.log(`$ raadkit ${args.join(' ')}\n${(r.stdout + r.stderr).trim()}\n`);
  return r;
};
const settings = () => JSON.parse(readFileSync(join(config, 'settings.json'), 'utf8'));

let source = process.env.RAADKIT_MARKETPLACE;
if (!source) {
  // Serve the plugin from a git repository, so Claude Code copies it into its cache as it does for GitHub.
  const repo = join(work, 'repo');
  cpSync(join(root, 'plugins/raadkit'), join(repo, 'plugins/raadkit'), {
    recursive: true,
    filter: (p) => !p.includes('node_modules'),
  });
  const git = (...a) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], {
      cwd: repo,
      stdio: 'pipe',
    });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'test');
  const market = join(work, 'marketplace');
  mkdirSync(join(market, '.claude-plugin'), { recursive: true });
  const catalog = JSON.parse(readFileSync(join(root, '.claude-plugin/marketplace.json'), 'utf8'));
  catalog.plugins[0].source = {
    source: 'git-subdir',
    url: pathToFileURL(join(repo, '.git')).href,
    path: 'plugins/raadkit',
  };
  writeFileSync(join(market, '.claude-plugin/marketplace.json'), JSON.stringify(catalog));
  source = market;
}

try {
  assert.equal(cli('setup', '--source', source, '--dry-run').status, 0);
  assert.deepEqual(settings(), original, 'dry run changed settings');
  assert.equal(cli('setup', '--source', source, '--yes').status, 0);
  const cache = join(config, 'plugins/cache/raadkit-marketplace/raadkit');
  const version = readdirSync(cache)[0];
  assert.ok(existsSync(join(cache, version, 'node_modules/playwright-core')), 'dependency was not installed');
  assert.match(cli('setup', '--source', source, '--yes').stdout, /already installed/);
  assert.equal(cli('doctor').status, 0);
  assert.equal(cli('update', '--yes').status, 0);

  // The first events of a session list what loaded. They are sent before any model call, so no usage is spent.
  const session = (...extra) => {
    const r = spawnSync(
      'claude',
      ['-p', 'hi', '--output-format', 'stream-json', '--verbose', '--max-turns', '1', ...extra],
      {
        cwd: project,
        encoding: 'utf8',
        shell: windows,
        timeout: 60_000,
        input: '',
        env: {
          ...env,
          ANTHROPIC_API_KEY: 'invalid-on-purpose',
          ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
          CLAUDE_CODE_MAX_RETRIES: '0',
          MCP_CONNECTION_NONBLOCKING: '0',
        },
      },
    );
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('{'));
    const init = lines.map((l) => JSON.parse(l)).find((e) => e.subtype === 'init');
    assert.ok(init, `no init event: ${r.stdout}${r.stderr}`);
    const mine = (list) => (list ?? []).filter((x) => JSON.stringify(x).includes('raadkit'));
    return {
      skills: mine(init.skills).sort(),
      servers: mine(init.mcp_servers),
      tools: mine(init.tools).length,
    };
  };
  const loaded = session();
  assert.deepEqual(loaded.skills, ['raadkit:prove', 'raadkit:simulate', 'raadkit:why']);
  let note = '';
  if (process.env.CLAUDE_CODE_SKIP_PLUGIN_MCP_SERVERS) {
    // Set by some hosted environments. Connect to the installed copy explicitly and say what was not tested.
    note = ' SKIPPED: automatic start of the plugin MCP server, which this environment disables.';
    const file = join(work, 'mcp.json');
    writeFileSync(
      file,
      JSON.stringify({
        mcpServers: { raadkit: { command: 'node', args: [join(cache, version, 'dist/server.mjs')] } },
      }),
    );
    Object.assign(loaded, session('--mcp-config', file), { startedBy: '--mcp-config' });
  }
  console.log('Claude Code session loaded:', JSON.stringify(loaded, null, 2), '\n');
  assert.equal(loaded.servers[0]?.status, 'connected');
  assert.equal(loaded.tools, 5);

  assert.equal(cli('uninstall', '--yes').status, 0);
  const after = settings();
  for (const [key, value] of Object.entries(original)) assert.deepEqual(after[key], value, `${key} changed`);
  assert.deepEqual([after.enabledPlugins ?? {}, after.extraKnownMarketplaces ?? {}], [{}, {}]);
  console.log(`PASS: clean install, repeat install, update, session load and removal.${note}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
