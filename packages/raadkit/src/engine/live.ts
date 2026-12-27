import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { RaadError } from '../errors.js';
import { isLoopbackHost } from './guard.js';

/** Reply headers that hosting companies add. A local app that returns one is passing requests on to a live system. */
const HOSTED: Record<string, string> = {
  'cf-ray': 'Cloudflare',
  'x-vercel-id': 'Vercel',
  'x-nf-request-id': 'Netlify',
  'x-amz-cf-id': 'Amazon CloudFront',
  'fly-request-id': 'Fly.io',
  'x-railway-request-id': 'Railway',
  'x-render-origin-server': 'Render',
};
const LIVE_KEY = /^((sk|rk|pk)_live_|rzp_live_|live_\w{20}|FLWSECK-(?!TEST))/;
const DATABASE = /^(postgres(ql)?|mysql|mariadb|mongodb(\+srv)?|rediss?|sqlserver|mssql):\/\//;
const ENV_FILES = ['.env', '.env.development', '.env.local', '.env.development.local'];

/** Signs that a person looked at and accepted, such as "cf-ray,STRIPE_KEY". */
const accepted = (name: string) =>
  (process.env['RAADKIT_ALLOW'] ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .includes(name.toLowerCase());

const stop = (what: string, name: string) =>
  new RaadError(
    'LIVE_SYSTEM',
    what,
    `Use test settings for this app. If a person has checked that nothing live is involved, set RAADKIT_ALLOW=${name} before starting RaadKit.`,
  );

/** The name of the first sign in these reply headers, or null. */
export function hostedHeader(headers: Record<string, string>): string | null {
  const name = Object.keys(HOSTED).find((h) => headers[h] && !accepted(h));
  // "vercel dev" runs on this computer and marks its replies with dev1.
  return name && !(name === 'x-vercel-id' && headers[name]!.startsWith('dev1')) ? name : null;
}

export const hostedError = (header: string) =>
  stop(
    `The local app returned a reply with the header "${header}", which ${HOSTED[header]} adds. Part of the app seems to be a live system.`,
    header,
  );

/**
 * Looks for live-looking keys and remote databases in .env files. Only names are returned, never values.
 * This is a warning system. It cannot prove that an app is safe to test.
 */
export function scanEnv(projectDir: string): { liveKeys: string[]; remoteDatabases: string[] } {
  const values = new Map<string, string>();
  for (const name of ENV_FILES) {
    const file = join(projectDir, name);
    if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size > 256_000) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const [, key, value] = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*["']?([^"'\s#]*)/.exec(line) ?? [];
      if (key) values.set(key, value ?? ''); // Later files replace earlier ones, as frameworks do.
    }
  }
  const liveKeys: string[] = [];
  const remoteDatabases: string[] = [];
  for (const [key, value] of values) {
    if (accepted(key)) continue;
    if (LIVE_KEY.test(value)) liveKeys.push(key);
    if (!DATABASE.test(value)) continue;
    const host = /@?([^@/]+)(?:\/|$)/.exec(value.replace(DATABASE, '').replace(/^.*@/, ''))?.[1] ?? '';
    const bare = host.split(',')[0]!.replace(/:\d+$/, '');
    // A name without a dot is a container on this computer.
    if (bare.includes('.') && !isLoopbackHost(bare)) remoteDatabases.push(key);
  }
  return { liveKeys, remoteDatabases };
}

export function assertNoLiveKeys(keys: string[]): void {
  if (keys.length)
    throw stop(
      `The .env files of this project hold live keys: ${keys.join(', ')}. A test could reach a real service.`,
      keys.join(','),
    );
}
