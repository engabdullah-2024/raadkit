import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startOrderApp } from '../../../../fixtures/order-app/server.mjs';
import { runScenario } from '../../src/engine/run.js';
import { orderScenario, tempRepo } from '../helpers.js';

// Written before the engine. [status, change in stored orders]
const EXPECTED = {
  unprotected: {
    'happy-path': ['PASS', 1],
    'lost-response': ['FAIL', 2],
    'lost-request': ['PASS', 1],
    'double-submit': ['FAIL', 2],
    'reload-and-retry': ['FAIL', 2],
  },
  'disabled-button': {
    'happy-path': ['PASS', 1],
    'lost-response': ['FAIL', 2],
    'lost-request': ['PASS', 1],
    'double-submit': ['PASS', 1],
    'reload-and-retry': ['FAIL', 2],
  },
  'memory-key': {
    'happy-path': ['PASS', 1],
    'lost-response': ['PASS', 1],
    'lost-request': ['PASS', 1],
    'double-submit': ['PASS', 1],
    'reload-and-retry': ['FAIL', 2],
  },
  'persisted-key': {
    'happy-path': ['PASS', 1],
    'lost-response': ['PASS', 1],
    'lost-request': ['PASS', 1],
    'double-submit': ['PASS', 1],
    'reload-and-retry': ['PASS', 1],
  },
} as const;

describe.each(Object.entries(EXPECTED))('variant %s', (variant, row) => {
  let app: { url: string; close(): Promise<void> };
  const project = tempRepo();
  beforeAll(async () => {
    app = await startOrderApp({ variant });
  });
  afterAll(() => app.close());
  it.each(Object.entries(row))('%s', async (scenario, [status, delta]) => {
    const { record } = await runScenario(orderScenario(app.url, { scenario, repeat: 3 }), {
      projectDir: project,
    });
    expect(record.status, record.reason).toBe(status);
    expect(record.trials.map((t) => t.delta)).toEqual([delta, delta, delta]);
    expect(record.confidence).toBe('high');
  });
});
