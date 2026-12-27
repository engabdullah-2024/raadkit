export type ErrorCode =
  | 'TARGET_NOT_LOOPBACK'
  | 'TARGET_UNREACHABLE'
  | 'REDIRECT_BLOCKED'
  | 'PROBE_FAILED'
  | 'BASELINE_MISMATCH'
  | 'FAULT_NOT_TRIGGERED'
  | 'NO_TIMEOUT'
  | 'LIVE_SYSTEM'
  | 'NEVER_QUIET'
  | 'AMBIGUOUS_REQUEST'
  | 'SETTLE_TIMEOUT'
  | 'STEP_FAILED'
  | 'BROWSER_MISSING'
  | 'DEPENDENCY_MISSING'
  | 'EVIDENCE_REQUIRED'
  | 'EVIDENCE_INVALID'
  | 'INVALID_INPUT'
  | 'NOT_CONFIRMED'
  | 'CLAUDE_NOT_FOUND'
  | 'COMMAND_FAILED';

/** Every user-facing failure says what happened and what to do next. */
export class RaadError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fix: string,
  ) {
    super(message);
    this.name = 'RaadError';
  }
}

export const errorText = (error: unknown): string =>
  error instanceof RaadError
    ? `${error.code}: ${error.message}\nFix: ${error.fix}`
    : `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
