import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hostedHeader, scanEnv } from '../../src/engine/live.js';
import { tempDir } from '../helpers.js';

afterEach(() => void delete process.env['RAADKIT_ALLOW']);
const env = (files: Record<string, string>) => {
  const dir = tempDir();
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return scanEnv(dir);
};
// Built from parts, so that scanners do not mistake these for real keys.
const live = (prefix: string) => `${prefix}_live_${'x'.repeat(24)}`;

describe('signs of a live system', () => {
  it('names live keys and never shows their values', () => {
    const found = env({ '.env': `STRIPE_SECRET_KEY="${live('sk')}"\nexport PUBLIC=${live('pk')}\nA=1` });
    expect(found.liveKeys).toEqual(['STRIPE_SECRET_KEY', 'PUBLIC']);
    expect(JSON.stringify(found)).not.toContain('xxxx');
  });
  it('accepts test keys, and a later file that replaces a live key', () => {
    expect(env({ '.env': 'S=sk_test_xxxx\nF=FLWSECK_TEST-xxxx' }).liveKeys).toEqual([]);
    expect(env({ '.env': `S=${live('sk')}`, '.env.local': 'S=sk_test_xxxx' }).liveKeys).toEqual([]);
  });
  it.each([
    ['postgres://u:p@db.example.com:5432/shop', true],
    ['mongodb+srv://u:p%40x@cluster0.abc.mongodb.net/shop', true],
    ['postgres://u:p@localhost:5432/shop', false],
    ['mongodb://127.0.0.1:27017/shop', false],
    ['mysql://root@db/shop', false], // a container name
    ['https://example.com', false],
  ])('database %s is remote: %s', (url, remote) => {
    expect(env({ '.env.local': `DATABASE_URL=${url}` }).remoteDatabases).toEqual(
      remote ? ['DATABASE_URL'] : [],
    );
  });
  it('knows hosting headers, but not the local Vercel tool', () => {
    expect(hostedHeader({ 'cf-ray': '1' })).toBe('cf-ray');
    expect(hostedHeader({ 'x-vercel-id': 'dev1::dev1::abc' })).toBeNull();
    expect(hostedHeader({ server: 'nginx' })).toBeNull();
  });
  it('lets a person accept one sign by name', () => {
    process.env['RAADKIT_ALLOW'] = 'CF-Ray, STRIPE';
    expect(hostedHeader({ 'cf-ray': '1' })).toBeNull();
    expect(env({ '.env': `STRIPE=${live('sk')}\nOTHER=${live('sk')}` }).liveKeys).toEqual(['OTHER']);
  });
});
