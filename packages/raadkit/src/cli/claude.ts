import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { RaadError } from '../errors.js';

export const MARKETPLACE = 'raadkit-marketplace';
export const PLUGIN = `raadkit@${MARKETPLACE}`;
export const DEFAULT_SOURCE = 'engabdullah-2024/raadkit';

const program = () => process.env['RAADKIT_CLAUDE'] ?? 'claude';
const quote = (arg: string) =>
  process.platform === 'win32' && /[\s&|<>^"]/.test(arg) ? `"${arg.replaceAll('"', '')}"` : arg;

/** Runs the official claude command. RaadKit never edits Claude Code settings itself. */
export function claude(args: string[]): { ok: boolean; out: string } {
  const options = { encoding: 'utf8', windowsHide: true, timeout: 180_000 } as const;
  // On Windows, claude can be a .cmd file, which needs a shell and one quoted command line.
  const r =
    process.platform === 'win32'
      ? spawnSync([program(), ...args].map(quote).join(' '), { ...options, shell: true })
      : spawnSync(program(), args, options);
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
}

export function requireClaude(): string {
  const { ok, out } = claude(['--version']);
  if (!ok)
    throw new RaadError(
      'CLAUDE_NOT_FOUND',
      'Claude Code was not found on this computer.',
      'Install it from https://code.claude.com/docs, open a new terminal, and try again.',
    );
  return out.split('\n')[0]!;
}

export function installed(): { version: string; enabled: boolean } | null {
  const { ok, out } = claude(['plugin', 'list', '--json']);
  if (!ok)
    throw new RaadError(
      'COMMAND_FAILED',
      `Could not list plugins. ${out.slice(0, 300)}`,
      'Run "claude update", then try again.',
    );
  try {
    const list = JSON.parse(out) as { id: string; version?: string; enabled?: boolean }[];
    const found = list.find((p) => p.id === PLUGIN);
    return found ? { version: found.version ?? 'unknown', enabled: found.enabled !== false } : null;
  } catch {
    throw new RaadError(
      'COMMAND_FAILED',
      'Claude Code returned a plugin list that RaadKit cannot read.',
      'Install with: /plugin install raadkit@raadkit-marketplace',
    );
  }
}

export function backupSettings(): string | null {
  const file = join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'settings.json');
  if (!existsSync(file)) return null;
  const copy = `${file}.raadkit-backup-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
  copyFileSync(file, copy);
  return copy;
}
