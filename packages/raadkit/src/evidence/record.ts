import { join } from 'node:path';
import { RaadError } from '../errors.js';
import { VERSION } from '../version.js';
import { codeState } from './code-state.js';
import { redact } from './redact.js';
import { verificationReport, type VerdictRecord } from './report.js';
import { newId, Store } from './store.js';
import type { Evidence } from './types.js';
import { claimSchema, judge, type Claim } from './verdict.js';

export async function recordClaim(projectDir: string, input: Claim): Promise<VerdictRecord> {
  const store = new Store(projectDir);
  const claim = claimSchema.parse(input);
  if (claim.evidence.some((id) => !/^(run|cmd)_/.test(id)))
    throw new RaadError(
      'EVIDENCE_INVALID',
      'Only run_ and cmd_ IDs are evidence.',
      'Cite IDs returned by raadkit_run or raadkit_script.',
    );
  const ids = [...new Set(claim.evidence)];
  const code = await codeState(projectDir);
  const judged = judge(
    claim,
    ids.map((id) => store.load<Evidence>(id)),
    code,
  );
  const record: VerdictRecord = {
    ...judged,
    id: newId('rec'),
    type: claim.type,
    claim: redact(claim.claim),
    category: claim.category,
    evidence: ids,
    agentNotes: claim.notes ? redact(claim.notes) : null,
    code,
    createdAt: new Date().toISOString(),
    toolVersion: VERSION,
  };
  store.save(record);
  return record;
}

export async function writeReport(
  projectDir: string,
  ids?: string[],
): Promise<{ path: string; id: string; summary: string }> {
  const store = new Store(projectDir);
  const chosen = ids?.length ? ids : store.list('rec').reverse();
  if (!chosen.length)
    throw new RaadError(
      'EVIDENCE_REQUIRED',
      'No verdicts have been recorded in this project.',
      'Use raadkit_record first.',
    );
  if (chosen.some((id) => !id.startsWith('rec_')))
    throw new RaadError(
      'INVALID_INPUT',
      'Reports combine rec_ IDs.',
      'Each run already has its own report.md.',
    );
  let verdicts = chosen.map((id) => store.load<VerdictRecord>(id));
  // Without explicit IDs, a later verdict on the same claim replaces the earlier one.
  if (!ids?.length) verdicts = [...new Map(verdicts.map((v) => [`${v.type}:${v.claim}`, v])).values()];
  const evidence = new Map(verdicts.flatMap((v) => v.evidence).map((id) => [id, store.load<Evidence>(id)]));
  const id = newId('rep');
  const { markdown, json } = verificationReport(id, verdicts, evidence, await codeState(projectDir));
  const folder = store.save({ ...json, id }, { 'report.md': markdown });
  return {
    id,
    path: join(folder, 'report.md'),
    summary: markdown.split('\n').slice(2).join('\n').split('\n## Evidence')[0]!.trim(),
  };
}
