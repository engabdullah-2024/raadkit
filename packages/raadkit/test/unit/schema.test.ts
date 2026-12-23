import { describe, expect, it } from 'vitest';
import { countAt, matchPath, parseScenario } from '../../src/engine/schema.js';
import { orderScenario } from '../helpers.js';

const base = orderScenario('http://127.0.0.1:1');
describe('scenario format', () => {
  it('accepts the documented example and applies defaults', () => {
    expect(parseScenario(base)).toMatchObject({ repeat: 3, screenshots: false, expect: { delta: 1 } });
  });
  it('rejects unknown fields, so typos and code cannot slip through', () => {
    expect(() => parseScenario({ ...base, evaluate: 'process.exit()' })).toThrow(/evaluate/);
    expect(() => parseScenario({ ...base, prepare: [{ run: 'rm -rf /' }] })).toThrow();
  });
  it('requires secrets to come from RAADKIT_ environment variables', () => {
    expect(() => parseScenario({ ...base, prepare: [{ fill: '#password', value: 'x' }] })).toThrow(
      /RAADKIT_/,
    );
    expect(() => parseScenario({ ...base, prepare: [{ fill: '#a', value: { env: 'AWS_SECRET' } }] })).toThrow(
      /RAADKIT_/,
    );
    parseScenario({ ...base, prepare: [{ fill: '#password', value: { env: 'RAADKIT_TEST_PASSWORD' } }] });
  });
  it('counts arrays and numbers', () => {
    expect(countAt({ a: { b: [1, 2] } }, '$.a.b')).toBe(2);
    expect(countAt({ total: 7 }, '$.total')).toBe(7);
    expect(countAt([1, 2, 3], '$')).toBe(3);
    expect(() => countAt({ a: 'x' }, '$.a')).toThrow(/number or a list/);
    expect(() => countAt({}, '$.missing')).toThrow();
  });
  it('matches request paths', () => {
    expect(matchPath('/api/orders', '/api/orders')).toBe(true);
    expect(matchPath('/api/*/orders', '/api/7/orders')).toBe(true);
    expect(matchPath('/api/*', '/api/7/orders')).toBe(false);
    expect(matchPath('/api/**', '/api/7/orders')).toBe(true);
    expect(matchPath('/api/orders', '/api/orders/7')).toBe(false);
  });
});
