import type { Scenario, ScenarioName } from '../engine/schema.js';

export type Status = 'PASS' | 'FAIL' | 'PARTIAL' | 'BLOCKED' | 'UNVERIFIED' | 'NOT_APPLICABLE';
export type Confidence = 'high' | 'medium' | 'low';
export interface CodeState {
  commit: string | null;
  tree: string | null;
}

interface Base {
  id: string;
  /** Set by the engine only. Agent statements are stored as notes on a verdict. */
  origin: 'tool';
  status: Status;
  confidence: Confidence;
  basis: string;
  code: CodeState;
  createdAt: string;
  toolVersion: string;
  project: string;
  limitations: string[];
}

export interface WriteEvent {
  method: string;
  path: string;
  outcome:
    | 'delivered'
    | 'response-dropped'
    | 'request-dropped'
    | 'response-held'
    | 'timed-out'
    | 'error-before-save'
    | 'error-after-save'
    | 'offline'
    | 'failed'
    | 'pending';
  /** What the real server answered. A simulated error is never shown here. */
  serverStatus: number | null;
  /** Short hash. Equal values mean the client sent the same key again. Null means none was recognised. */
  idempotencyKey: string | null;
  keyIn?: 'header' | 'body';
  /** GraphQL operation name. */
  operation?: string;
  /** Sent while the page loaded or the form was filled in, so it was never disturbed. */
  beforeSubmit?: true;
  /** Milliseconds after the submit. */
  sentMs?: number;
}

export interface Trial {
  before: number;
  after: number;
  delta: number;
  screens: ('success' | 'error')[];
  writes: WriteEvent[];
  retried: boolean;
  notes: string[];
  pageText: string;
  consoleErrors: string[];
  blockedHosts: string[];
  screenshot?: string;
  error?: { code: string; message: string; fix: string };
}

/** person: answered a form. setting: a command line flag or an environment variable. agent: reported by the AI. */
export type Confirmation = 'person' | 'setting' | 'agent';

export interface ScenarioEvidence extends Base {
  kind: 'scenario';
  category: 'runtime';
  scenario: ScenarioName;
  /** Same value for runs that share every setting except the scenario name. */
  fingerprint: string;
  spec: Scenario;
  environment: { os: string; node: string; browser: string };
  expected: string;
  observed: string;
  reason?: string;
  baseline: Trial | null;
  trials: Trial[];
  /** Two separate orders without a fault, which prove that the count can show a duplicate. */
  secondOrder?: Trial;
  /** Who said that the app uses test data. */
  confirmedBy?: Confirmation;
}

export const COMMAND_CATEGORIES = ['build', 'typecheck', 'test', 'lint'] as const;
export type CommandCategory = (typeof COMMAND_CATEGORIES)[number];
export interface CommandEvidence extends Base {
  kind: 'command';
  category: CommandCategory;
  command: string;
  exitCode: number | null;
  durationMs: number;
  outputTail: string;
}

export type Evidence = ScenarioEvidence | CommandEvidence;
