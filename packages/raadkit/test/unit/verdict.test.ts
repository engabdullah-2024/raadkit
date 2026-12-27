import { describe, expect, it } from 'vitest';
import { judge } from '../../src/evidence/verdict.js';
import type { Evidence } from '../../src/evidence/types.js';

const now = { commit: 'c1', tree: 't1' };
const run = (over: Partial<Evidence> = {}): Evidence =>
  ({
    id: 'run_1',
    origin: 'tool',
    kind: 'scenario',
    status: 'PASS',
    confidence: 'high',
    code: now,
    fingerprint: 'f',
    scenario: 'lost-response',
    category: 'runtime',
    toolVersion: '0.2.0',
    ...over,
  }) as Evidence;
const req = (over = {}) => ({
  type: 'requirement' as const,
  claim: 'one order',
  category: 'runtime' as const,
  status: 'PASS' as const,
  evidence: ['run_1'],
  ...over,
});
const hyp = (over = {}) => ({
  type: 'hypothesis' as const,
  claim: 'retry after lost response',
  status: 'supported' as const,
  evidence: ['a', 'b'],
  ...over,
});
const rejects = (input: Parameters<typeof judge>[0], ev: Evidence[], text: RegExp, code = now) =>
  expect(() => judge(input, ev, code)).toThrow(text);

describe('verdict rules', () => {
  it('accepts PASS with matching tool evidence', () =>
    expect(judge(req(), [run()], now).confidence).toBe('high'));
  it('rejects PASS and FAIL without evidence', () => {
    rejects(req({ evidence: [] }), [], /evidence/i);
    rejects(req({ status: 'FAIL', evidence: [] }), [], /evidence/i);
  });
  it('rejects evidence that did not come from the tool', () =>
    rejects(req(), [run({ origin: 'agent' as never })], /collected by RaadKit/));
  it('rejects PASS backed by any run that did not pass', () => {
    rejects(req(), [run({ status: 'FAIL' })], /did not pass/);
    rejects(req(), [run(), run({ id: 'r2', status: 'UNVERIFIED' })], /did not pass/);
  });
  it('rejects FAIL when nothing failed', () =>
    rejects(req({ status: 'FAIL' }), [run()], /None of the cited/));
  it('rejects stale evidence, and evidence of unknown age keeps confidence below high', () => {
    rejects(req(), [run({ code: { commit: 'c0', tree: 't0' } })], /different version/);
    const none = { commit: null, tree: null };
    expect(judge(req(), [run({ code: none })], none).confidence).toBe('medium');
  });
  it.each(['0.1.0', '0.1.1'])('does not trust a PASS from %s, but still accepts its FAIL', (toolVersion) => {
    const old = { toolVersion };
    rejects(req(), [run(old)], /0\.1\.\d, which had weaker rules/);
    const fail = run({ ...old, id: 'a', status: 'FAIL' });
    rejects(hyp(), [fail, run({ ...old, id: 'b', scenario: 'lost-request' })], /weaker rules/);
    expect(judge(req({ status: 'FAIL' }), [fail], now).status).toBe('FAIL');
  });
  it('says so when git could not be read, instead of blaming the code', () =>
    rejects(req(), [run({ code: { commit: null, tree: null } })], /could not read the code version/));
  it('never makes a verdict more certain than its evidence', () =>
    expect(judge(req(), [run(), run({ id: 'r2', confidence: 'low' })], now).confidence).toBe('low'));
  it('keeps evidence valid when tested code is committed unchanged', () =>
    expect(judge(req(), [run({ code: { commit: 'c0', tree: 't1' } })], now).status).toBe('PASS'));
  it('never lets a build prove runtime behaviour', () => {
    rejects(req(), [run({ kind: 'command', category: 'build' })], /cannot support/);
    expect(judge(req({ category: 'build' }), [run({ kind: 'command', category: 'build' })], now).status).toBe(
      'PASS',
    );
    rejects(req({ category: 'test' }), [run({ kind: 'command', category: 'build' })], /cannot support/);
  });
  it('requires a reason when nothing was proven', () => {
    rejects(req({ status: 'UNVERIFIED', evidence: [] }), [], /notes/);
    expect(judge(req({ status: 'UNVERIFIED', evidence: [], notes: 'no endpoint' }), [], now).confidence).toBe(
      'low',
    );
  });
  it('requires a contrast before a cause is supported', () => {
    const fail = run({ id: 'a', status: 'FAIL' });
    rejects(hyp({ evidence: ['a'] }), [fail], /contrast/);
    rejects(hyp(), [fail, run({ id: 'b', status: 'FAIL', scenario: 'lost-request' })], /contrast/);
    rejects(hyp(), [fail, run({ id: 'b', fingerprint: 'other', scenario: 'lost-request' })], /same steps/);
    expect(judge(hyp(), [fail, run({ id: 'b', scenario: 'lost-request' })], now).confidence).toBe('high');
  });
  it('rejects a contrast that changes both the condition and the code', () =>
    rejects(
      hyp(),
      [
        run({ id: 'a', status: 'FAIL', code: { commit: 'c', tree: 'old' } }),
        run({ id: 'b', scenario: 'lost-request' }),
      ],
      /one thing/,
    ));
});
