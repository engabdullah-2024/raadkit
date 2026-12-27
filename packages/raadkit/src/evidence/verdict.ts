import { z } from 'zod';
import { RaadError } from '../errors.js';
import {
  COMMAND_CATEGORIES,
  type CodeState,
  type Confidence,
  type Evidence,
  type ScenarioEvidence,
} from './types.js';

export const claimSchema = z.strictObject({
  type: z.enum(['requirement', 'hypothesis']),
  claim: z.string().min(3).max(500),
  category: z
    .enum(['runtime', ...COMMAND_CATEGORIES])
    .default('runtime')
    .describe('For requirements: the kind of proof needed'),
  status: z
    .enum([
      'PASS',
      'FAIL',
      'PARTIAL',
      'BLOCKED',
      'UNVERIFIED',
      'NOT_APPLICABLE',
      'supported',
      'eliminated',
      'unresolved',
    ])
    .describe('Upper case for requirements. supported, eliminated or unresolved for hypotheses'),
  evidence: z.array(z.string()).max(20).default([]).describe('IDs returned by raadkit_run or raadkit_script'),
  notes: z
    .string()
    .max(2000)
    .optional()
    .describe('Your own reasoning. Stored as an agent statement, never as proof'),
});
export type Claim = z.input<typeof claimSchema>;
export interface Judged {
  status: Claim['status'];
  confidence: Confidence;
  basis: string;
  limitations: string[];
}

const reject = (message: string, fix: string) => new RaadError('EVIDENCE_REQUIRED', message, fix);
/** 0.1.0 could miss duplicates, and 0.1.x passed apps that saved data but showed an error. See the changelog. */
export const passedTooEasily = (toolVersion: string) => toolVersion.startsWith('0.1.');
const sameCode = (a: CodeState, b: CodeState) => a.tree === b.tree;

/** The rules that stop a claim from being stronger than its evidence. */
export function judge(input: Claim, evidence: Evidence[], current: CodeState): Judged {
  const { type, status, notes, category } = claimSchema.parse(input);
  if (evidence.some((e) => e.origin !== 'tool'))
    throw reject(
      'Evidence must be collected by RaadKit.',
      'Cite IDs returned by raadkit_run or raadkit_script.',
    );
  const outdated = evidence.find(
    (e) => e.kind === 'scenario' && e.status === 'PASS' && passedTooEasily(e.toolVersion),
  );
  if (outdated && (status === 'PASS' || status === 'supported'))
    throw reject(
      `${outdated.id} passed with RaadKit ${outdated.toolVersion}, which had weaker rules for a PASS.`,
      'Run the scenario again with this version.',
    );
  const isHypothesisStatus = ['supported', 'eliminated', 'unresolved'].includes(status);
  if (isHypothesisStatus !== (type === 'hypothesis'))
    throw new RaadError(
      'INVALID_INPUT',
      `"${status}" cannot be used for a ${type}.`,
      'Requirements use PASS, FAIL and so on. Hypotheses use supported, eliminated or unresolved.',
    );
  return type === 'hypothesis'
    ? judgeHypothesis(status, evidence, notes)
    : judgeRequirement(status, category, evidence, current, notes);
}

function judgeRequirement(
  status: Claim['status'],
  category: string,
  evidence: Evidence[],
  current: CodeState,
  notes?: string,
): Judged {
  if (['BLOCKED', 'UNVERIFIED', 'NOT_APPLICABLE', 'PARTIAL'].includes(status) && !notes?.trim())
    throw reject(`${status} needs notes that explain why.`, 'Add notes with the reason or the missing part.');
  if (['BLOCKED', 'UNVERIFIED', 'NOT_APPLICABLE'].includes(status))
    return { status, confidence: 'low', basis: 'Not proven. See notes.', limitations: [] };

  if (!evidence.length)
    throw reject(
      `${status} needs at least one piece of tool-collected evidence.`,
      'Run raadkit_run or raadkit_script first, or record UNVERIFIED.',
    );
  const wrong = evidence.find((e) => e.category !== category);
  if (wrong)
    throw reject(
      `${wrong.id} is ${wrong.category} evidence and cannot support a ${category} claim.`,
      'A build or test result says nothing about runtime behavior. Collect matching evidence or change the claim.',
    );
  if (evidence.some((e) => (e.code.tree === null) !== (current.tree === null)))
    throw reject(
      'RaadKit could not read the code version from git, so it cannot tell whether this evidence is current.',
      'Check that "git status" works in this project, then run the evidence again.',
    );
  if (evidence.some((e) => !sameCode(e.code, current)))
    throw reject(
      'The cited evidence was collected from a different version of the code.',
      'Restart the app if needed, then run it again.',
    );
  if (status === 'PASS') {
    const bad = evidence.find((e) => e.status !== 'PASS');
    if (bad)
      throw reject(
        `${bad.id} did not pass (${bad.status}).`,
        'Record FAIL or PARTIAL, or fix the problem and run again.',
      );
  } else if (status === 'FAIL' && !evidence.some((e) => e.status === 'FAIL')) {
    throw reject('None of the cited evidence failed.', 'Cite the failing run, or record another status.');
  }

  const unknownCode = current.tree === null;
  const allHigh = evidence.every((e) => e.confidence === 'high');
  return {
    status,
    confidence: evidence.some((e) => e.confidence === 'low')
      ? 'low'
      : allHigh && !unknownCode
        ? 'high'
        : 'medium',
    basis: `${evidence.length} tool-collected result${evidence.length > 1 ? 's' : ''} for the current code.`,
    limitations: [
      'RaadKit checks that the evidence matches this kind of claim. A person should check that the wording fits what was tested.',
      ...(unknownCode
        ? ['This project is not in git, so RaadKit cannot tell whether the code changed after the test.']
        : []),
    ],
  };
}

function judgeHypothesis(status: Claim['status'], evidence: Evidence[], notes?: string): Judged {
  if (status === 'unresolved') {
    if (!notes?.trim()) throw reject('unresolved needs notes that say what is missing.', 'Add notes.');
    return { status, confidence: 'low', basis: 'Not decided. See notes.', limitations: [] };
  }
  if (!evidence.length)
    throw reject(
      `${status} needs tool-collected evidence.`,
      'Run a scenario that would come out differently if the hypothesis were wrong.',
    );
  if (status === 'eliminated') {
    return {
      status,
      confidence: 'medium',
      basis: `Contradicted by ${evidence.map((e) => e.id).join(', ')}.`,
      limitations: ["The link between this result and the hypothesis is the agent's reasoning."],
    };
  }

  const runs = evidence.filter((e): e is ScenarioEvidence => e.kind === 'scenario');
  const failed = runs.filter((r) => r.status === 'FAIL');
  const passed = runs.filter((r) => r.status === 'PASS');
  if (!failed.length || !passed.length)
    throw reject(
      'A supported cause needs a contrast: one run that fails and one that passes.',
      'Change one condition, such as lost-response to lost-request, and run again.',
    );
  if (new Set(runs.map((r) => r.fingerprint)).size > 1)
    throw reject(
      'The runs do not use the same steps, so they are not a fair contrast.',
      'Repeat with the same scenario file.',
    );
  const isolated = failed.some((f) =>
    passed.some((p) => (f.scenario === p.scenario) !== sameCode(f.code, p.code)),
  );
  if (!isolated)
    throw reject(
      'The contrast must change exactly one thing: the condition or the code.',
      'Compare two scenarios on the same code, or one scenario before and after a fix.',
    );
  return {
    status,
    confidence: runs.every((r) => r.confidence === 'high') ? 'high' : 'medium',
    basis: `Outcome changes when one thing changes (${failed[0]!.id} fails, ${passed[0]!.id} passes).`,
    limitations: [
      "The contrast isolates the condition. The explanation in code terms is still the agent's reasoning.",
    ],
  };
}
