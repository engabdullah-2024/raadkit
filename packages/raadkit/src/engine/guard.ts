import { lookup as dnsLookup } from 'node:dns/promises';
import { isIPv4 } from 'node:net';
import { RaadError } from '../errors.js';

type Lookup = (host: string, options: { all: true }) => Promise<{ address: string; family: number }[]>;

/** True only for this computer. Private network addresses do not count. */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || (isIPv4(h) && h.startsWith('127.'));
}

/** Returns the parsed URL, or refuses before any request is sent. There is no override. */
export async function assertLoopback(raw: string, lookup: Lookup = dnsLookup): Promise<URL> {
  const refuse = (why: string) =>
    new RaadError(
      'TARGET_NOT_LOOPBACK',
      `${why} RaadKit only runs against apps on this computer.`,
      'Start the app locally with test data and use a URL such as http://localhost:3000.',
    );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw refuse('The target is not a valid URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw refuse(`"${url.protocol}" is not supported.`);
  if (url.username || url.password) throw refuse('The target must not contain a user name or password.');
  if (!isLoopbackHost(url.hostname)) throw refuse(`"${url.hostname}" is not a loopback address.`);
  if (url.hostname === 'localhost') {
    const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
    if (addresses.some((a) => !isLoopbackHost(a.address)))
      throw refuse(`"${url.hostname}" resolves to an address outside this computer.`);
  }
  return url;
}
