import { redactDeep } from './redact.js';
import { passedTooEasily, type Judged } from './verdict.js';
import type { CodeState, CommandEvidence, Evidence, ScenarioEvidence, Trial } from './types.js';

export interface VerdictRecord extends Judged {
  id: string;
  type: 'requirement' | 'hypothesis';
  claim: string;
  category: string;
  evidence: string[];
  agentNotes: string | null;
  code: CodeState;
  createdAt: string;
  toolVersion: string;
}

/** Page and log text is untrusted, so it must not be able to change the shape of a report. */
export const cell = (text: string) => text.replace(/[\r\n]+/g, ' ').replace(/[\\|`<>[\]]/g, '\\$&');
const code = (c: CodeState) =>
  c.tree
    ? `commit ${c.commit?.slice(0, 10) ?? 'none'}, content ${c.tree.slice(0, 10)}`
    : 'unknown (not in git)';
const bullets = (items: string[]) => items.map((i) => `- ${i}`).join('\n');

function trialRow(label: string, t: Trial): string {
  const writes = t.writes
    .map(
      (w) =>
        `${w.outcome}${w.serverStatus ? ` (server ${w.serverStatus})` : ''}${w.idempotencyKey ? ` key ${w.idempotencyKey}` : ''}${w.beforeSubmit ? ' before the submit' : w.sentMs === undefined ? '' : ` at ${(w.sentMs / 1000).toFixed(1)} s`}`,
    )
    .join(', then ');
  return `| ${label} | ${writes || 'none'} | ${t.screens.join(', then ') || 'none'} | ${t.before} → ${t.after} | ${cell(t.error ? t.error.message : t.notes.join(' ')) || 'none'} |`;
}

export function runReport(r: ScenarioEvidence): string {
  const all = [...(r.baseline ? [r.baseline] : []), ...r.trials, ...(r.secondOrder ? [r.secondOrder] : [])];
  const confirmed = {
    person: ' A person confirmed in a form that the app uses test data.',
    setting: ' The app was confirmed to use test data by a command line flag or a setting.',
    agent: ' The AI reported that the user confirmed test data. RaadKit could not ask the user directly.',
  };
  const pageText = [...new Set(all.map((t) => t.pageText).filter(Boolean))];
  const consoleErrors = [...new Set(all.flatMap((t) => t.consoleErrors))].slice(0, 10);
  const blocked = [...new Set(all.flatMap((t) => t.blockedHosts))];
  return `# ${r.status}: ${r.scenario}

**Expected:** ${r.expected}
**Observed:** ${r.observed}
**Confidence:** ${r.confidence}. ${r.basis}
${r.reason ? `**Reason:** ${cell(r.reason)}\n` : ''}
## Trials

| Trial | Write requests | Screen | Stored count | Notes |
| --- | --- | --- | --- | --- |
${[r.baseline ? trialRow('Control, no fault', r.baseline) : '', ...r.trials.map((t, i) => trialRow(String(i + 1), t)), r.secondOrder ? trialRow('Two separate orders, no fault', r.secondOrder) : ''].filter(Boolean).join('\n')}

Times count from the submit. Equal key values mean the client sent the same idempotency key again. RaadKit looks for keys under common names in the headers and the body, so a request without one here may still carry a key under another name.
${pageText.length ? `\n## Text shown by the app\n\n${bullets(pageText.map(cell))}\n` : ''}${consoleErrors.length ? `\n## Browser console errors\n\n${bullets(consoleErrors.map(cell))}\n` : ''}${blocked.length ? `\n## Blocked hosts\n\n${bullets(blocked.map(cell))}\n` : ''}
## Reproduce

1. Start the app at ${r.spec.target} with test data.
2. Run \`npx raadkit run .raadkit/${r.id}/scenario.json --confirm-test-data\`

If the scenario contained personal data, it was redacted in that file and must be filled in again.

## Limitations

${bullets(r.limitations)}

## Origin

Collected by RaadKit ${r.toolVersion} as ${r.id} at ${r.createdAt}. Project ${cell(r.project)}, ${code(r.code)}. ${r.environment.browser}, Node ${r.environment.node}, ${r.environment.os}.${r.confirmedBy ? confirmed[r.confirmedBy] : ''}
`;
}

export function commandReport(r: CommandEvidence): string {
  return `# ${r.status}: ${r.category}

**Command:** \`${r.command}\`
**Result:** ${r.basis} ${(r.durationMs / 1000).toFixed(1)} s.

This supports a claim about ${r.category} only. It says nothing about how the app behaves when it runs.

## Last lines of output

${r.outputTail
  .split('\n')
  .map((l) => `    ${l}`)
  .join('\n')}

Collected by RaadKit ${r.toolVersion} as ${r.id} at ${r.createdAt}. ${code(r.code)}.
`;
}

/** Combines recorded verdicts. Anything judged on older code is marked stale. */
export function verificationReport(
  id: string,
  verdicts: VerdictRecord[],
  evidence: Map<string, Evidence>,
  now: CodeState,
): { markdown: string; json: object } {
  const isStale = (v: VerdictRecord) =>
    v.code.tree !== now.tree ||
    ((v.status === 'PASS' || v.status === 'supported') &&
      v.category === 'runtime' &&
      passedTooEasily(v.toolVersion));
  const section = (type: VerdictRecord['type'], title: string) => {
    const items = verdicts.filter((v) => v.type === type);
    if (!items.length) return '';
    return `\n## ${title}\n\n| Status | Claim | Proof | Confidence | Evidence |\n| --- | --- | --- | --- | --- |\n${items
      .map(
        (v) =>
          `| ${v.status}${isStale(v) ? ' (stale)' : ''} | ${cell(v.claim)} | ${v.category} | ${v.confidence} | ${v.evidence.join(', ') || 'none'} |`,
      )
      .join('\n')}\n`;
  };
  const counts = new Map<string, number>();
  for (const v of verdicts) counts.set(v.status, (counts.get(v.status) ?? 0) + 1);
  const notes = verdicts
    .filter((v) => v.agentNotes)
    .map((v) => `**${cell(v.claim)}:** ${cell(v.agentNotes!)}`);
  const used = [...new Set(verdicts.flatMap((v) => v.evidence))]
    .map((e) => evidence.get(e))
    .filter((e): e is Evidence => !!e);
  const limits = [
    ...new Set([
      ...verdicts.flatMap((v) => v.limitations),
      ...used.flatMap((e) => e.limitations).filter((l) => !l.startsWith('The app keeps')),
    ]),
  ];
  const markdown = `# RaadKit report

${[...counts].map(([s, n]) => `${n} ${s}`).join(', ') || 'No verdicts recorded.'}
${verdicts.some(isStale) ? '\n**Some verdicts are stale:** the code changed after they were recorded, or RaadKit 0.1.x recorded them, which had weaker rules for a PASS. Run them again before relying on them.\n' : ''}${section('requirement', 'Requirements')}${section('hypothesis', 'Causes considered')}${used.length ? `\n## Evidence\n\n${bullets(used.map((e) => `[${e.id}](../${e.id}/report.md): ${e.status}, ${e.kind === 'scenario' ? `${e.scenario}. ${e.observed}` : `${e.category} (\`${e.command}\`). ${e.basis}`}`))}\n` : ''}${notes.length ? `\n## Agent notes (reasoning, not proof)\n\n${bullets(notes)}\n` : ''}
## Limitations

${bullets(limits.length ? limits : ['No evidence was collected.'])}

${id}, generated ${new Date().toISOString()} for ${code(now)}.
`;
  return {
    markdown,
    json: redactDeep({
      id,
      code: now,
      verdicts: verdicts.map((v) => ({ ...v, stale: isStale(v) })),
      evidence: used,
    }),
  };
}
