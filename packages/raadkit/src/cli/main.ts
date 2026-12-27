import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Command, Option } from 'commander';
import { startOrderApp, VARIANTS } from '../../../../fixtures/order-app/server.mjs';
import demoScenario from '../../../../fixtures/order-app/scenario.json' with { type: 'json' };
import { checkEnvironment, formatChecks } from '../engine/check.js';
import { runScenarios, showScenario } from '../engine/run.js';
import { SCENARIOS } from '../engine/schema.js';
import { errorText, RaadError } from '../errors.js';
import { Store } from '../evidence/store.js';
import type { ScenarioEvidence, Status } from '../evidence/types.js';
import { VERSION } from '../version.js';
import {
  backupSettings,
  claude,
  DEFAULT_SOURCE,
  installed,
  MARKETPLACE,
  PLUGIN,
  requireClaude,
} from './claude.js';

const say = (text = '') => void process.stdout.write(`${text}\n`);
const cwd = process.cwd();
const exitFor = (statuses: Status[]) =>
  statuses.includes('FAIL') ? 1 : statuses.every((s) => s === 'PASS') ? 0 : 2;

interface ChangeOptions {
  dryRun?: boolean;
  yes?: boolean;
}

/** Shows the plan, asks, backs up settings, then runs each official command. */
async function change(commands: string[][], options: ChangeOptions): Promise<boolean> {
  say('This will run:');
  for (const c of commands) say(`  claude ${c.join(' ')}`);
  if (options.dryRun) {
    say('\nDry run. Nothing was changed.');
    return false;
  }
  if (!options.yes) {
    if (!process.stdin.isTTY)
      throw new RaadError(
        'NOT_CONFIRMED',
        'Confirmation is needed.',
        'Add --yes to continue without a question.',
      );
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const reply = await rl.question('\nContinue? [y/N] ');
    rl.close();
    if (!/^y(es)?$/i.test(reply.trim())) {
      say('Nothing was changed.');
      return false;
    }
  }
  const backup = backupSettings();
  if (backup) say(`Settings backup: ${backup}`);
  for (const c of commands) {
    const { ok, out } = claude(c);
    if (!ok)
      throw new RaadError(
        'COMMAND_FAILED',
        `"claude ${c.join(' ')}" failed.\n${out.slice(0, 600)}`,
        backup
          ? `Correct the problem and run the command again. To undo, restore ${backup}.`
          : 'Correct the problem and run the command again.',
      );
  }
  return true;
}
const isOlder = (a: string, b: string) =>
  a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }) < 0;
const RELOAD = 'Start a new Claude Code session, or run /reload-plugins in an open one.';

const program = new Command('raadkit')
  .description('Trace the cause. Test the consequences.')
  .version(VERSION)
  .showHelpAfterError();
const changing = (command: Command) =>
  command
    .option('--dry-run', 'show what would run and change nothing')
    .option('-y, --yes', 'do not ask for confirmation');

changing(program.command('setup').description('install the Claude Code plugin'))
  .option('--source <source>', 'marketplace repository or path', DEFAULT_SOURCE)
  .action(async (o: ChangeOptions & { source: string }) => {
    say(`Found Claude Code ${requireClaude()}`);
    const now = installed();
    if (now) return say(`RaadKit ${now.version} is already installed. Use "raadkit update" to update it.`);
    const done = await change(
      [
        ['plugin', 'marketplace', 'add', o.source],
        ['plugin', 'install', PLUGIN],
      ],
      o,
    );
    if (done) say(`Done. ${RELOAD}`);
  });

changing(program.command('update').description('update the plugin')).action(async (o: ChangeOptions) => {
  requireClaude();
  const before = installed();
  if (!before)
    throw new RaadError(
      'INVALID_INPUT',
      'RaadKit is not installed in Claude Code.',
      'Run: npx raadkit setup',
    );
  const done = await change(
    [
      ['plugin', 'marketplace', 'update', MARKETPLACE],
      ['plugin', 'update', PLUGIN],
    ],
    o,
  );
  if (!done) return;
  // The official commands also succeed when there was nothing newer to install, so look at the result.
  const after = installed()?.version;
  if (after !== before.version) return say(`Updated from ${before.version} to ${after}. ${RELOAD}`);
  if (!after || !isOlder(after, VERSION)) return say(`The plugin is up to date (${after}).`);
  throw new RaadError(
    'COMMAND_FAILED',
    `The plugin is still version ${after}, and this command is version ${VERSION}. It was probably installed from a folder on this computer, which cannot be updated.`,
    'Run "npx raadkit@latest uninstall", then "npx raadkit@latest setup". Your evidence is kept.',
  );
});

changing(program.command('uninstall').description('remove the plugin and keep project evidence')).action(
  async (o: ChangeOptions) => {
    requireClaude();
    if (!installed()) return say('RaadKit is not installed. Nothing to remove.');
    const done = await change(
      [
        ['plugin', 'uninstall', PLUGIN],
        ['plugin', 'marketplace', 'remove', MARKETPLACE],
      ],
      o,
    );
    if (done) say(`Done. ${RELOAD}`);
    if (done) say('Evidence in .raadkit/ folders was kept. Delete those folders if you no longer need them.');
  },
);

program
  .command('doctor')
  .description('check Node, browser, Claude Code and optionally a local app')
  .argument('[url]', 'loopback URL of your app')
  .action(async (url?: string) => {
    const checks = await checkEnvironment(cwd, url);
    try {
      const version = requireClaude();
      checks.push({ name: 'Claude Code', ok: true, detail: version });
      const now = installed();
      checks.push({
        name: 'Plugin',
        ok: !!now?.enabled,
        detail: now
          ? `${now.version}${now.enabled ? '' : ' is disabled. Fix: claude plugin enable ' + PLUGIN}`
          : 'not installed. Fix: npx raadkit setup',
      });
    } catch (error) {
      checks.push({ name: 'Claude Code', ok: false, detail: errorText(error) });
    }
    say(formatChecks(checks));
    process.exitCode = checks.every((c) => c.ok) ? 0 : 2;
  });

program
  .command('status')
  .description('show the installed plugin and recent results in this project')
  .action(() => {
    requireClaude();
    const now = installed();
    say(
      now
        ? `Plugin ${now.version}, ${now.enabled ? 'enabled' : 'disabled'}. CLI ${VERSION}.`
        : `Plugin not installed. CLI ${VERSION}.`,
    );
    const store = new Store(cwd);
    const recent = store.list('run').slice(0, 5);
    say(recent.length ? '\nRecent runs:' : '\nNo runs in this project.');
    for (const id of recent) {
      try {
        const r = store.load<ScenarioEvidence>(id);
        say(`  ${r.status.padEnd(10)} ${r.scenario.padEnd(17)} ${id}`);
      } catch (error) {
        say(`  unreadable ${id}: ${error instanceof RaadError ? error.message : 'unknown problem'}`);
      }
    }
  });

interface RunCommand {
  scenario?: string;
  confirmTestData?: boolean;
  json?: boolean;
  show?: boolean;
}
program
  .command('run')
  .description('run a saved scenario. Exit code 0 pass, 1 fail, 2 not decided')
  .argument('<file>')
  .option('--scenario <names>', `comma-separated, or "all" (${SCENARIOS.join(', ')})`)
  .option('--confirm-test-data', 'confirm that the app uses test data and test credentials')
  .option('--json', 'print full records as JSON')
  .option('--show', 'watch one slow trial in a visible browser. Nothing is saved, and it is not evidence')
  .action(async (file: string, o: RunCommand) => {
    if (!o.confirmTestData)
      throw new RaadError(
        'NOT_CONFIRMED',
        'This creates records in your app.',
        'Check that the app uses test data and test credentials, then add --confirm-test-data.',
      );
    if (!existsSync(file)) throw new RaadError('INVALID_INPUT', `${file} does not exist.`, 'Check the path.');
    let input: Record<string, unknown>;
    try {
      input = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    } catch {
      throw new RaadError('INVALID_INPUT', `${file} is not valid JSON.`, 'Correct the file and try again.');
    }
    const names =
      o.scenario === 'all'
        ? [...SCENARIOS]
        : o.scenario
          ? o.scenario.split(',').map((n) => n.trim())
          : [String(input['scenario'])];
    if (o.show) {
      for (const name of names) {
        const { trial, expected } = await showScenario(input, name, { projectDir: cwd });
        say(
          `${name}: ${trial.error ? `${trial.error.message} Fix: ${trial.error.fix}` : `${trial.delta} stored, ${expected} expected. The last screen showed ${trial.screens.at(-1) ?? 'nothing'}.`}`,
        );
      }
      return say('\nThis was a slow replay. It was not saved. Run it again without --show for evidence.');
    }
    const results = await runScenarios(input, names, {
      projectDir: cwd,
      confirmedBy: 'setting',
      onRecord: ({ record, folder }) => {
        if (!o.json)
          say(
            `${record.status.padEnd(10)} ${record.scenario}: ${record.observed}${record.reason ? `\n           ${record.reason}` : ''}\n           ${join(folder, 'report.md')}`,
          );
      },
    });
    const all = results.map((r) => r.record);
    if (o.json) say(JSON.stringify(all, null, 2));
    process.exitCode = exitFor(all.map((r) => r.status));
  });

program
  .command('demo')
  .description('reproduce the duplicate-order defect in a bundled local app')
  .addOption(new Option('--variant <name>', 'test one version only').choices(VARIANTS))
  .action(async (o: { variant?: string }) => {
    const names = ['lost-response', 'lost-request', 'double-submit', 'reload-and-retry'];
    say('Stored orders after one checkout. The correct answer is always 1.\n');
    say(['version'.padEnd(17), ...names.map((n) => n.padEnd(18))].join(''));
    for (const variant of o.variant ? [o.variant] : VARIANTS) {
      const app = await startOrderApp({ variant });
      try {
        const results = await runScenarios({ ...demoScenario, target: `${app.url}/`, repeat: 1 }, names, {
          projectDir: cwd,
          confirmedBy: 'setting',
          ownApp: true,
        });
        const row = results.map(({ record }) =>
          `${record.status} (${record.trials[0]?.delta ?? '?'})`.padEnd(18),
        );
        say(variant.padEnd(17) + row.join(''));
      } finally {
        await app.close();
      }
    }
    say(`\nReports: ${join(cwd, '.raadkit')}`);
  });

try {
  await program.parseAsync();
} catch (error) {
  process.stderr.write(`${errorText(error)}\n`);
  process.exitCode = 2;
}
