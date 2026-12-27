import { z } from 'zod';
import { RaadError } from '../errors.js';

export const SCENARIOS = [
  'happy-path',
  'lost-response',
  'lost-request',
  'double-submit',
  'reload-and-retry',
  'slow-response',
  'client-timeout',
  'server-error',
  'error-after-save',
  'offline-reconnect',
  'order-again',
] as const;
export type ScenarioName = (typeof SCENARIOS)[number];

const selector = z.string().min(1).max(500);
const SENSITIVE_FIELD = /pass|secret|token|card|cvv|cvc|otp|ssn/i;
const value = z.union([
  z.string().max(2000),
  z.strictObject({
    env: z.string().regex(/^RAADKIT_[A-Z0-9_]+$/, 'Environment variables must start with RAADKIT_'),
  }),
]);

export const stepSchema = z.union([
  z
    .strictObject({ fill: selector, value })
    .refine((s) => typeof s.value !== 'string' || !SENSITIVE_FIELD.test(s.fill), {
      message: 'Use {"env": "RAADKIT_..."} for sensitive fields so the value never enters a file or the chat',
    }),
  z.strictObject({ click: selector }),
  z.strictObject({ check: selector }),
  z.strictObject({ select: selector, value: z.string().max(500) }),
  z.strictObject({ press: selector, key: z.string().max(40) }),
  z.strictObject({ waitFor: selector }),
]);
export type Step = z.infer<typeof stepSchema>;

export const scenarioSchema = z.strictObject({
  scenario: z.enum(SCENARIOS),
  target: z.string().describe('Loopback page URL that holds the form'),
  login: z
    .strictObject({ url: z.string(), steps: z.array(stepSchema).max(20), done: selector })
    .optional()
    .describe('Runs before each trial. "done" is visible after login'),
  prepare: z
    .array(stepSchema)
    .max(30)
    .default([])
    .describe('Steps before submitting. {{run}} becomes a unique value per trial'),
  submit: selector.describe('Selector of the submit button'),
  request: z
    .strictObject({
      method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']).default('POST'),
      path: z.string().startsWith('/'),
      operation: z
        .string()
        .regex(/^\w{1,100}$/)
        .optional()
        .describe('GraphQL operation name, when several operations share one path'),
    })
    .describe('The write request to disturb. * matches one path segment, ** matches any'),
  settled: z
    .strictObject({
      success: selector,
      error: selector,
      timeoutMs: z.int().min(500).max(60_000).default(10_000),
      quietMs: z
        .int()
        .min(0)
        .max(60_000)
        .default(3_000)
        .describe('Keep watching until no matching request was sent for this long, to catch late retries'),
      giveUpMs: z
        .int()
        .min(500)
        .max(120_000)
        .default(35_000)
        .describe('client-timeout only: how long to wait for the app to give up'),
    })
    .describe('Selectors shown after success and after an error'),
  probe: z
    .union([
      z.strictObject({
        get: z.string(),
        count: z.string().regex(/^\$(\.[\w-]+|\[\d+\])*$/),
      }),
      z
        .strictObject({
          page: z.string(),
          rows: selector.describe('Matches one element per stored record'),
          text: z.string().min(1).max(500).optional().describe('Count only rows that contain this text'),
          ready: selector.optional().describe('Visible once the list has finished loading'),
        })
        .refine((p) => `${p.page}${p.text ?? ''}`.includes('{{run}}'), {
          message: 'Put {{run}} in page or text, so that only records from this trial are counted',
        }),
    ])
    .describe(
      'Where stored data is counted. A GET endpoint with a path such as $.orders to a list or number, or a page with one element per record',
    ),
  expect: z
    .strictObject({
      delta: z.int().min(0).max(100).default(1),
      screen: z
        .enum(['match', 'any'])
        .default('match')
        .describe('match: fail when data was saved but the customer sees an error. any: ignore the message'),
      second: z
        .enum(['stored', 'refused'])
        .optional()
        .describe('order-again only: what the app should do with a second, separate order'),
    })
    .prefault({}),
  repeat: z.int().min(1).max(20).default(3),
  screenshots: z.boolean().default(false).describe('Off by default because screenshots cannot be redacted'),
});
export type ScenarioInput = z.input<typeof scenarioSchema>;
export type Scenario = z.infer<typeof scenarioSchema>;

/** The address that is read to count stored data. */
export const probeAddress = (probe: Scenario['probe']) => ('get' in probe ? probe.get : probe.page);

export function parseScenario(input: unknown): Scenario {
  const result = scenarioSchema.safeParse(input);
  if (result.success) return result.data;
  throw new RaadError(
    'INVALID_INPUT',
    `The scenario is not valid.\n${z.prettifyError(result.error)}`,
    'Correct the fields listed above. The format is documented in docs/scenarios.md.',
  );
}

export const fillTemplate = (text: string, run: string) => text.replaceAll('{{run}}', run);

export function matchPath(pattern: string, path: string): boolean {
  const source = pattern
    .split(/(\*\*|\*)/)
    .map((part) =>
      part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('');
  return new RegExp(`^${source}$`).test(path);
}

/** Reads a number, or the length of a list, from a JSON body. */
export function countAt(body: unknown, path: string): number {
  let current: unknown = body;
  for (const [, key, index] of path.matchAll(/\.([\w-]+)|\[(\d+)\]/g)) {
    current = (current as Record<string, unknown> | null | undefined)?.[(key ?? index) as string];
  }
  if (Array.isArray(current)) return current.length;
  if (typeof current === 'number' && Number.isFinite(current)) return current;
  throw new RaadError(
    'PROBE_FAILED',
    `The value at ${path} is not a number or a list.`,
    'Point probe.count at a list, such as $.orders, or at a number, such as $.total.',
  );
}
