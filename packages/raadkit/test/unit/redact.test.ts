import { describe, expect, it } from 'vitest';
import { redact } from '../../src/evidence/redact.js';

const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
const apiKey = `sk-${'ant'}-${'a1B2'.repeat(8)}`; // built here so secret scanners stay quiet
const githubToken = `ghp${'_'}${'aB3d'.repeat(9)}`;
const awsKey = `AK${'IA'}${'ABCD1234'.repeat(2)}`;
describe('redaction', () => {
  it.each([
    ['Authorization: Bearer abcdef1234567890', 'abcdef1234567890'],
    [`token was ${jwt}`, jwt],
    ['{"password":"hunter2-planted"}', 'hunter2-planted'],
    ["{'apiKey': 'planted-key-value'}", 'planted-key-value'],
    ['GET /x?access_token=planted123&page=2', 'planted123'],
    ['Cookie: session=planted-cookie; theme=dark', 'planted-cookie'],
    ['set-cookie: sid=planted-sid; HttpOnly', 'planted-sid'],
    [`key ${apiKey} used`, apiKey],
    [githubToken, githubToken],
    [awsKey, awsKey],
    ['mail to person@company.so now', 'person@company.so'],
    ['paid with 4242 4242 4242 4242 today', '4242 4242 4242 4242'],
    ['postgres://admin:planted-db-pass@localhost/db', 'planted-db-pass'],
    ['DB_PASSWORD=planted-env', 'planted-env'],
  ])('hides the secret in %s', (text, secret) => expect(redact(text)).not.toContain(secret));

  it('hides known values, including URL-encoded ones', () => {
    const out = redact('a s3cr et/1 b s3cr%20et%2F1', ['s3cr et/1']);
    expect(out).not.toMatch(/s3cr/);
  });
  it('keeps useful text and reserved test addresses', () => {
    const text = 'POST /api/orders 201 for raad-1@example.test, 1234567890123 items';
    expect(redact(text)).toBe(text);
  });
});
