import { describe, expect, it } from 'vitest';
import { assertLoopback, isLoopbackHost } from '../../src/engine/guard.js';

describe('loopback guard', () => {
  it.each(['localhost', 'shop.localhost', '127.0.0.1', '127.9.9.9', '[::1]', '::1'])('allows %s', (h) =>
    expect(isLoopbackHost(h)).toBe(true),
  );
  it.each([
    'example.com',
    '10.0.0.5',
    '192.168.1.4',
    '172.16.0.1',
    '0.0.0.0',
    '169.254.169.254',
    '[::]',
    '[fe80::1]',
    'localhost.example.com',
    '127.0.0.1.nip.io',
    'notlocalhost',
    '[2001:db8::1]',
  ])('refuses %s', (h) => expect(isLoopbackHost(h)).toBe(false));

  it('refuses localhost when it resolves elsewhere', async () => {
    const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
    await expect(assertLoopback('http://localhost:3000', lookup)).rejects.toMatchObject({
      code: 'TARGET_NOT_LOOPBACK',
    });
  });
  it.each(['ftp://localhost', 'file:///etc/passwd', 'http://user:pw@localhost', 'not a url'])(
    'refuses %s',
    async (u) => expect(assertLoopback(u)).rejects.toMatchObject({ code: 'TARGET_NOT_LOOPBACK' }),
  );
  it('normalises numeric addresses before deciding', async () => {
    await expect(assertLoopback('http://2130706433/')).resolves.toMatchObject({ hostname: '127.0.0.1' });
    await expect(assertLoopback('http://134744072/')).rejects.toMatchObject({ code: 'TARGET_NOT_LOOPBACK' });
  });
});
