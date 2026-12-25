import { createHash, randomBytes } from 'node:crypto';
import { basename, join, resolve } from 'node:path';
import { launchBrowser, Session, type Browser, type Fault } from '../browser/session.js';
import { RaadError } from '../errors.js';
import { codeState } from '../evidence/code-state.js';
import { redactDeep } from '../evidence/redact.js';
import { runReport } from '../evidence/report.js';
import { newId, Store } from '../evidence/store.js';
import type { Confidence, ScenarioEvidence, Status, Trial } from '../evidence/types.js';
import { VERSION } from '../version.js';
import { assertLoopback } from './guard.js';
import { parseScenario, type Scenario, type ScenarioName } from './schema.js';

const FAULTS: Record<ScenarioName, Fault> = {
  'happy-path': null,
  'double-submit': null,
  'lost-request': 'drop-request',
  'lost-response': 'drop-response',
  'reload-and-retry': 'drop-response',
};

export const DESCRIPTIONS: Record<ScenarioName, string> = {
  'happy-path': 'The user submits once and nothing goes wrong.',
  'lost-response':
    'The server handles the request, the response is lost, and the user retries after an error.',
  'lost-request': 'The request is lost before it reaches the server, and the user retries after an error.',
  'double-submit': 'The user double-clicks the submit button.',
  'reload-and-retry':
    'The server handles the request, the response is lost, and the user reloads the page and submits again.',
};

const afterSubmit = (writes: Trial['writes']) => writes.filter((w) => !w.beforeSubmit);

async function trial(
  browser: Browser,
  spec: Scenario,
  scenario: ScenarioName,
  shot?: string,
): Promise<Trial> {
  const session = await Session.open(browser, spec, randomBytes(4).toString('hex'), FAULTS[scenario]);
  const screens: Trial['screens'] = [];
  const notes: string[] = [];
  let retried = false;
  let before = 0;
  let after = 0;
  let error: Trial['error'];
  try {
    await session.login();
    await session.goto(spec.target);
    before = after = await session.probe();
    await session.prepare();
    const sent = session.writes.length;
    if (!(await session.submit(scenario === 'double-submit' ? 2 : 1)))
      throw new RaadError(
        'STEP_FAILED',
        `Could not click "${spec.submit}" within 10 s.`,
        'Check the submit selector, and that nothing covers the button or keeps it disabled.',
      );
    screens.push(await session.settle(sent));

    // Some apps show success first and send later.
    if (FAULTS[scenario] && !session.disturbed) await session.watch();
    if (FAULTS[scenario] && !session.disturbed)
      throw new RaadError(
        'FAULT_NOT_TRIGGERED',
        `No ${spec.request.method} request matched ${spec.request.path}${spec.request.operation ? ` with the operation ${spec.request.operation}` : ''} after the submit, so nothing was disturbed.`,
        'Check request.method, request.path and request.operation against the browser network log.',
      );
    const status = session.disturbed?.serverStatus ?? null;
    if (FAULTS[scenario] === 'drop-response' && (status ?? 500) >= 400)
      throw new RaadError(
        'FAULT_NOT_TRIGGERED',
        `The server answered the disturbed request with ${status ?? 'no response'}, so nothing was saved before the response was lost.`,
        'Check the app log, then use valid test data.',
      );

    if (FAULTS[scenario] && screens[0] === 'error') {
      if (scenario === 'reload-and-retry') await session.reload();
      const ready =
        scenario !== 'reload-and-retry' ||
        (await session.prepare().then(
          () => true,
          () => false,
        ));
      const already = session.writes.length;
      const outcome = ready ? await session.retry() : 'unavailable';
      retried = outcome === 'sent';
      if (retried) screens.push(await session.settle(already));
      else
        notes.push(
          outcome === 'recovered'
            ? 'The app recovered by itself, so the user did not retry.'
            : 'The form could not be submitted again, so no retry was sent.',
        );
    }
    const quiet = await session.watch();
    const last = await session.screen();
    if (last && last !== screens.at(-1)) screens.push(last);
    if (FAULTS[scenario] && screens[0] === 'success')
      notes.push(
        session.writes.at(-1) === session.disturbed
          ? 'The screen showed success, although the app never received an answer.'
          : 'The app recovered by itself, so the user did not retry.',
      );
    after = await session.probe();
    if (!quiet && after - before === spec.expect.delta)
      throw new RaadError(
        'NEVER_QUIET',
        `Requests that match ${spec.request.path} never stopped, so the stored count may not be final.`,
        'Make request.path or request.operation match only the submitted write.',
      );
    if (scenario === 'happy-path' && FAULTS[spec.scenario]) {
      const names = new Set(afterSubmit(session.writes).map((w) => w.operation ?? w.path));
      if (names.size > 1)
        throw new RaadError(
          'AMBIGUOUS_REQUEST',
          `One submit sent different requests that all match: ${[...names].join(', ')}. RaadKit cannot tell which one to disturb.`,
          'Name the one that stores the data, with a narrower request.path or with request.operation for GraphQL.',
        );
    }
    if (screens.at(-1) === 'error' && after > before)
      notes.push('Data was saved, but the last screen shows an error.');
    if (shot) await session.screenshot(shot);
  } catch (e) {
    error =
      e instanceof RaadError
        ? { code: e.code, message: e.message, fix: e.fix }
        : {
            code: 'UNEXPECTED',
            message: String((e as Error)?.message ?? e).slice(0, 300),
            fix: 'Run again. If it repeats, report it with this record.',
          };
  }
  const result: Trial = {
    before,
    after,
    delta: after - before,
    screens,
    retried,
    notes,
    writes: session.writes,
    pageText: await session.pageText().catch(() => ''),
    consoleErrors: session.consoleErrors,
    blockedHosts: [...session.blockedHosts],
    ...(shot && !error ? { screenshot: basename(shot) } : {}),
    ...(error ? { error } : {}),
  };
  await session.close().catch(() => {});
  return redactDeep(result, session.secrets);
}

const records = (n: number) => `${n} new record${n === 1 ? '' : 's'}`;

interface Conclusion {
  status: Status;
  confidence: Confidence;
  basis: string;
  observed: string;
  reason?: string;
}

function conclude(spec: Scenario, baseline: Trial, trials: Trial[]): Conclusion {
  const want = spec.expect.delta;
  if (baseline.error)
    return {
      status: 'BLOCKED',
      confidence: 'low',
      basis: 'The undisturbed control run did not finish.',
      observed: 'Nothing could be concluded.',
      reason: `${baseline.error.code}: ${baseline.error.message} Fix: ${baseline.error.fix}`,
    };
  if (baseline.delta !== want || baseline.screens[0] !== 'success')
    return {
      status: 'BLOCKED',
      confidence: 'low',
      basis: 'The undisturbed control run did not behave as expected.',
      observed: `Without any fault: ${records(baseline.delta)}, and the screen showed ${baseline.screens[0]}.`,
      reason: `BASELINE_MISMATCH: expected ${records(want)} and a success screen before adding a fault. Fix: correct expect.delta, the probe or the selectors, or fix the normal flow first.`,
    };

  const finished = trials.filter((t) => !t.error);
  const failed = finished.filter((t) => t.delta !== want);
  const counts = [...new Set(finished.map((t) => t.delta))].map(records).join(' or ');
  const falseSuccess = failed.some((t) => t.screens.at(-1) === 'success')
    ? ' The last screen still showed success.'
    : '';
  const observed = finished.length
    ? `${counts} in ${finished.length} of ${trials.length} trials.${falseSuccess}`
    : 'No trial finished.';
  const agree = failed.length === trials.length || (failed.length === 0 && finished.length === trials.length);
  const confidence: Confidence = agree && trials.length >= 3 ? 'high' : 'medium';
  const basis = `${trials.length} trial${trials.length > 1 ? 's' : ''}${agree ? ' with the same outcome' : ' with mixed outcomes'}, plus a control run without the fault.`;
  if (failed.length)
    return {
      status: 'FAIL',
      confidence,
      basis,
      observed,
      ...(agree ? {} : { reason: `Failed in ${failed.length} of ${trials.length} trials.` }),
    };
  const broken = trials.find((t) => t.error)?.error;
  if (broken)
    return {
      status: 'UNVERIFIED',
      confidence: 'low',
      basis,
      observed,
      reason: `${broken.code}: ${broken.message} Fix: ${broken.fix}`,
    };
  return { status: 'PASS', confidence, basis, observed };
}

export function fingerprint(spec: Scenario): string {
  const { scenario: _s, repeat: _r, screenshots: _p, ...shared } = spec;
  return createHash('sha256').update(JSON.stringify(shared)).digest('hex').slice(0, 16);
}

export async function runScenario(
  input: unknown,
  options: { projectDir: string },
): Promise<{ record: ScenarioEvidence; folder: string }> {
  const spec = parseScenario(input);
  await assertLoopback(spec.target);
  if (spec.login) await assertLoopback(new URL(spec.login.url, spec.target).href);
  await assertLoopback(new URL(spec.probe.get, spec.target).href);

  const store = new Store(options.projectDir);
  const id = newId('run');
  const createdAt = new Date().toISOString();
  const code = await codeState(options.projectDir);
  const browser = await launchBrowser();
  const browserVersion = `${browser.browserType().name()} ${browser.version()}`;
  let baseline: Trial;
  const trials: Trial[] = [];
  try {
    const folder = store.open(id);
    baseline = await trial(browser, spec, 'happy-path');
    const healthy =
      !baseline.error && baseline.delta === spec.expect.delta && baseline.screens[0] === 'success';
    for (let i = 1; healthy && i <= spec.repeat; i++)
      trials.push(
        await trial(
          browser,
          spec,
          spec.scenario,
          spec.screenshots ? join(folder, `trial-${i}.png`) : undefined,
        ),
      );
  } finally {
    await browser.close();
  }

  const sentInControl = afterSubmit(baseline.writes).length;
  const watched = spec.settled.quietMs / 1000;
  const created = [baseline, ...trials].reduce((sum, t) => sum + Math.max(0, t.delta), 0);
  const record: ScenarioEvidence = {
    id,
    origin: 'tool',
    kind: 'scenario',
    category: 'runtime',
    createdAt,
    toolVersion: VERSION,
    project: basename(resolve(options.projectDir)),
    code,
    scenario: spec.scenario,
    fingerprint: fingerprint(spec),
    spec: redactDeep(spec),
    environment: {
      os: `${process.platform} ${process.arch}`,
      node: process.version,
      browser: browserVersion,
    },
    expected: `${records(spec.expect.delta)} per completed action. ${DESCRIPTIONS[spec.scenario]}`,
    baseline,
    trials,
    ...conclude(spec, baseline, trials),
    limitations: [
      'RaadKit cannot tell whether the running app was built from the current code. Restart it after changes.',
      `The app keeps the ${created} test record${created === 1 ? '' : 's'} created by this run.`,
      watched
        ? `RaadKit stopped watching after ${watched} s without a matching request. A later retry would not be seen. Raise settled.quietMs if the app retries later.`
        : 'RaadKit did not wait for late retries, because settled.quietMs is 0.',
      ...(FAULTS[spec.scenario] && sentInControl > 1
        ? [`One submit sent ${sentInControl} matching requests. Only the first was disturbed.`]
        : []),
      'This does not check that a second order that the customer wants is still accepted.',
      'Only the browser was observed. Calls the server makes to other systems are not visible.',
      ...(code.tree === null ? ['This project is not in git, so the code version is unknown.'] : []),
    ],
  };
  const folder = store.save(record, {
    'report.md': runReport(record),
    'scenario.json': `${JSON.stringify(record.spec, null, 2)}\n`,
  });
  return { record, folder };
}
