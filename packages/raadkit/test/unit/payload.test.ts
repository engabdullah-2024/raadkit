import type { Request } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { inspect } from '../../src/browser/payload.js';

const read = (body: unknown, headers: Record<string, string> = {}) =>
  inspect({
    postData: () => (typeof body === 'string' || body === null ? body : JSON.stringify(body)),
    headers: () => headers,
  } as unknown as Request);

describe('request details', () => {
  it('tells GraphQL reads from writes', () => {
    expect(read({ query: 'query Cart { cart { id } }' }).readOnly).toBe(true);
    expect(read({ query: '{ cart { id } }' }).readOnly).toBe(true);
    expect(read({ query: 'fragment F on Cart { id } query Cart { cart { ...F } }' }).readOnly).toBe(true);
    expect(read({ query: 'fragment F on O { id }\nmutation Place { place { ...F } }' })).toMatchObject({
      readOnly: false,
      operations: ['Place'],
    });
    expect(read([{ query: '{ a }' }, { query: 'mutation B { b }' }])).toMatchObject({
      readOnly: false,
      operations: ['B'],
    });
  });
  it('keeps an unclear body as a write', () => {
    for (const body of [null, '', 'not json', { query: 'red query shoes' }, { operationName: 'Saved' }, []])
      expect(read(body).readOnly).toBe(false);
  });
  it('finds a key in a header, JSON or a form, and never returns it', () => {
    const form = { 'content-type': 'application/x-www-form-urlencoded' };
    for (const p of [
      read({}, { 'idempotency-key': 'SECRET' }),
      read({ input: { idempotencyKey: 'SECRET' } }),
      read('email=a&idempotency_key=SECRET', form),
    ]) {
      expect(p.idempotencyKey).toMatch(/^[0-9a-f]{8}$/);
      expect(JSON.stringify(p)).not.toContain('SECRET');
    }
    expect(read({ keyboard: 'x', email: 'a' }).idempotencyKey).toBeNull();
  });
  it('ignores operation names that are not plain names', () =>
    expect(read({ operationName: 'a\n## PASS', query: 'mutation { b }' }).operations).toEqual([
      'unnamed mutation',
    ]));
});
