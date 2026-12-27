import { createHash, randomBytes } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { launchBrowser, Session, type Browser, type Fault } from '../browser/session.js';
import { RaadError, type ErrorCode } from '../errors.js';
import { codeState } from '../evidence/code-state.js';
import { redactDeep } from '../evidence/redact.js';
import { runReport } from '../evidence/report.js';
import { newId, Store } from '../evidence/store.js';
import type { Confidence, Confirmation, ScenarioEvidence, Status, Trial } from '../evidence/types.js';
import { VERSION } from '../version.js';
import { assertLoopback } from './guard.js';
import { assertNoLiveKeys, scanEnv } from './live.js';
import { parseScenario, probeAddress, type Scenario, type ScenarioName } from './schema.js';

const FAULTS: Record<ScenarioName, Fault> = {
  'happy-path': null,
  'double-submit': null,
  'order-again': null,
  'lost-request': 'drop-request',
  'lost-response': 'drop-response',
  'reload-and-retry': 'drop-response',
  'slow-response': 'hold-response',
  'client-timeout': 'hang',
  'server-error': 'error-before-save',
  'error-after-save': 'error-after-save',
  'offline-reconnect': 'offline',
};

export const DESCRIPTIONS: Record<ScenarioName, string> = {
  'happy-path': 'The user submits once and nothing goes wrong.',
  'lost-response':
    'The server handles the request, the response is lost, and the user retries after an error.',
  'lost-request': 'The request is lost before it reaches the server, and the user retries after an error.',
  'double-submit': 'The user double-clicks the submit button.',
  'reload-and-retry':
    'The server handles the request, the response is lost, and the user reloads the page and submits again.',
  'slow-response':
    'The server handles the request, the response takes 3 seconds, and the user clicks again while waiting.',
  'client-timeout':
    'The server handles the request, the response never arrives, the app gives up, and the user retries.',
  'server-error': 'The server answers 503 without saving anything, and the user retries.',
  'error-after-save': 'The server saves the data and then answers 500, and the user retries.',
  'offline-reconnect':
    'The connection is gone when the user submits, it comes back, and the user retries if the app did not.',
  'order-again': 'The user completes one action, then does the same again on purpose.',
};

/** Trials that may run at the same time. They mostly wait, so three fit on two processor cores. */
const SIDE_BY_SIDE = availableParallelism() > 1 ? 3 : 1;
/** Problems that a quieter computer would not solve. */
const SETTLED_ERRORS: ErrorCode[] = [
  'NO_TIMEOUT',
  'FAULT_NOT_TRIGGERED',
  'LIVE_SYSTEM',
  'REDIRECT_BLOCKED',
  'INVALID_INPUT',
];

const afterSubmit = (writes: Trial['writes']) => writes.filter((w) => !w.beforeSubmit);
/** Records that a correct app stores in one trial. */
const wanted = (spec: Scenario, scenario: ScenarioName) =>
  spec.expect.delta * (scenario === 'order-again' && spec.expect.second !== 'refused' ? 2 : 1);

type Screens = Trial['screens'];
interface Story {
  screens: Screens;
  notes: string[];
  retried: boolean;
}

async function submitOnce(session: Session, spec: Scenario, times: 1 | 2 = 1): Promise<number> {
  const sent = session.writes.length;
  if (!(await session.submit(times)))
    throw new RaadError(
      'STEP_FAILED',
      `Could not click "${spec.submit}" within 10 s.`,
      'Check the submit selector, and that nothing covers the button or keeps it disabled.',
    );
  return sent;
}

const notTriggered = (spec: Scenario) =>
  new RaadError(
    'FAULT_NOT_TRIGGERED',
    `No ${spec.request.method} request matched ${spec.request.path}${spec.request.operation ? ` with the operation ${spec.request.operation}` : ''} after the submit, so nothing was disturbed.`,
    'Check request.method, request.path and request.operation against the browser network log.',
  );

/** Tries again as the user would, and waits for the result. */
async function retry(session: Session, story: Story): Promise<void> {
  const already = session.writes.length;
  const outcome = await session.retry();
  story.retried = outcome === 'sent';
  if (story.retried) story.screens.push(await session.settle(already));
  else
    story.notes.push(
      outcome === 'recovered'
        ? 'The app recovered by itself, so the user did not retry.'
        : 'The form could not be submitted again, so no retry was sent.',
    );
}

/** What the user does in each scenario. Fills in the story as it goes, so that it survives an error. */
async function act(
  session: Session,
  spec: Scenario,
  scenario: ScenarioName,
  story: Story,
  matchedInControl: boolean,
): Promise<void> {
  const { screens, notes } = story;
  const fault = FAULTS[scenario];

  if (fault === 'offline') {
    await session.goOffline();
    await submitOnce(session, spec);
    const seen = await session.stayOffline();
    if (seen) screens.push(seen);
    // Give the app the first chance to send, so that RaadKit does not click as well.
    await session.watch();
    if (!session.disturbed && !matchedInControl) throw notTriggered(spec);
    const now = await session.screen();
    if (now === 'success') {
      if (now !== seen) screens.push(now);
      if (session.writes.at(-1)?.outcome !== 'offline')
        notes.push('The app sent it by itself after the connection returned, so the user did not retry.');
    } else await retry(session, story);
    return;
  }

  const sent = await submitOnce(session, spec, scenario === 'double-submit' ? 2 : 1);

  if (scenario === 'slow-response' || scenario === 'client-timeout') {
    if (!(await session.disturb(sent))) throw notTriggered(spec);
    if (scenario === 'slow-response') {
      story.retried = await session.clickImpatiently();
      if (!story.retried) notes.push('The user could not click again while waiting.');
    } else if (!(await session.givesUp()))
      throw new RaadError(
        'NO_TIMEOUT',
        `The app was still waiting after ${spec.settled.giveUpMs / 1000} s and never gave up, so there was no timeout to test. A customer would see it wait the whole time.`,
        'If the app has a longer timeout, raise settled.giveUpMs. If it has none, this scenario does not apply.',
      );
  }
  screens.push(await session.settle(sent));
  if (!fault) {
    if (scenario !== 'order-again') return;
    if (screens[0] !== 'success')
      throw new RaadError(
        'BASELINE_MISMATCH',
        'The first order did not succeed.',
        'Fix the normal flow first.',
      );
    await session.watch();
    await session.goto(spec.target);
    await session.prepare();
    screens.push(await session.settle(await submitOnce(session, spec)));
    return;
  }

  // Some apps show success first and send later.
  if (!session.disturbed) await session.watch();
  if (!session.disturbed) throw notTriggered(spec);
  const status = session.disturbed.serverStatus;
  if (fault !== 'drop-request' && fault !== 'error-before-save' && (status ?? 500) >= 400)
    throw new RaadError(
      'FAULT_NOT_TRIGGERED',
      `The server answered the disturbed request with ${status ?? 'no response'}, so nothing was saved before the fault.`,
      'Check the app log, then use valid test data.',
    );

  if (screens[0] === 'error') {
    if (scenario !== 'reload-and-retry') return retry(session, story);
    await session.reload();
    const ready = await session.prepare().then(
      () => true,
      () => false,
    );
    if (ready) await retry(session, story);
    else notes.push('The form could not be submitted again, so no retry was sent.');
  }
}

async function trial(
  browser: Browser,
  spec: Scenario,
  scenario: ScenarioName,
  { shot, matchedInControl = true }: { shot?: string; matchedInControl?: boolean } = {},
): Promise<Trial> {
  const session = await Session.open(browser, spec, randomBytes(4).toString('hex'), FAULTS[scenario]);
  const story: Story = { screens: [], notes: [], retried: false };
  const { screens, notes } = story;
  let before = 0;
  let after = 0;
  let error: Trial['error'];
  try {
    await session.login();
    await session.goto(spec.target);
    before = after = await session.probe();
    session.checkLive();
    await session.prepare();
    await act(session, spec, scenario, story, matchedInControl);
    session.checkLive();

    const quiet = await session.watch();
    const last = await session.screen();
    if (last && last !== screens.at(-1)) screens.push(last);
    // For these the reply is late or never comes, so a success screen is not a surprise.
    if (
      FAULTS[scenario] &&
      !['offline-reconnect', 'slow-response'].includes(scenario) &&
      screens[0] === 'success'
    )
      notes.push(
        session.writes.at(-1) === session.disturbed
          ? 'The screen showed success, although the app never received a good answer.'
          : 'The app recovered by itself, so the user did not retry.',
      );
    after = await session.probe();
    if (!quiet && after - before === wanted(spec, scenario))
      throw new RaadError(
        'NEVER_QUIET',
        `Requests that match ${spec.request.path} never stopped, so the stored count may not be final.`,
        'Make request.path or request.operation match only the submitted write.',
      );
    if (screens.at(-1) === 'error' && after > before)
      notes.push('Data was saved, but the last screen shows an error.');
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
  // Also after an error, because that is when a picture helps most.
  const taken =
    !!shot &&
    (await session.screenshot(shot).then(
      () => true,
      () => false,
    ));
  const result: Trial = {
    before,
    after,
    delta: after - before,
    screens,
    retried: story.retried,
    notes,
    writes: session.writes,
    pageText: await session.pageText().catch(() => ''),
    consoleErrors: session.consoleErrors,
    blockedHosts: [...session.blockedHosts],
    ...(taken ? { screenshot: basename(shot) } : {}),
    ...(error ? { error } : {}),
  };
  await session.close().catch(() => {});
  return redactDeep(result, session.secrets);
}

const records = (n: number) => `${n} new record${n === 1 ? '' : 's'}`;

type Outcome = 'ok' | 'too-many' | 'false-success' | 'false-error' | 'not-recovered' | 'refused';
const SAYS: Partial<Record<Outcome, string>> = {
  'false-success': ' The customer was told it worked.',
  'false-error': ' It was saved, but the customer was told it failed.',
  'not-recovered': ' The customer could not complete it.',
  refused: ' The app refused the second order.',
};

/** Compares what was stored with what the customer saw. */
function outcomeOf(spec: Scenario, scenario: ScenarioName, t: Trial): Outcome {
  const want = wanted(spec, scenario);
  const last = t.screens.at(-1);
  if (scenario === 'order-again' && last === 'error' && t.delta === spec.expect.delta)
    return spec.expect.second === 'refused' ? 'ok' : 'refused';
  if (t.delta > want) return 'too-many';
  if (t.delta < want) return last === 'success' ? 'false-success' : 'not-recovered';
  return last === 'error' && want > 0 && spec.expect.screen === 'match' ? 'false-error' : 'ok';
}

interface Conclusion {
  status: Status;
  confidence: Confidence;
  basis: string;
  observed: string;
  reason?: string;
}

const healthy = (spec: Scenario, t: Trial) =>
  !t.error && t.delta === spec.expect.delta && t.screens[0] === 'success';

function conclude(spec: Scenario, baseline: Trial, trials: Trial[], shared: boolean): Conclusion {
  const blocked = { status: 'BLOCKED', confidence: 'low' } as const;
  if (baseline.error)
    return {
      ...blocked,
      basis: 'The undisturbed control run did not finish.',
      observed: 'Nothing could be concluded.',
      reason: `${baseline.error.code}: ${baseline.error.message} Fix: ${baseline.error.fix}`,
    };
  if (!healthy(spec, baseline))
    return {
      ...blocked,
      basis: 'The undisturbed control run did not behave as expected.',
      observed: `Without any fault: ${records(baseline.delta)}, and the screen showed ${baseline.screens[0]}.`,
      reason: `BASELINE_MISMATCH: expected ${records(spec.expect.delta)} and a success screen before adding a fault. Fix: correct expect.delta, the probe or the selectors, or fix the normal flow first.`,
    };

  const { scenario } = spec;
  const finished = trials.filter((t) => !t.error).map((t) => ({ t, outcome: outcomeOf(spec, scenario, t) }));
  const refused = spec.expect.second === undefined ? finished.filter((f) => f.outcome === 'refused') : [];
  const failed = finished.filter((f) => f.outcome !== 'ok' && !refused.includes(f));
  const counts = [...new Set(finished.map((f) => f.t.delta))].map(records).join(' or ');
  const says = [
    ...new Set(
      [...failed, ...refused].map((f) =>
        f.outcome === 'too-many' && f.t.screens.at(-1) === 'success'
          ? ' The last screen still showed success.'
          : (SAYS[f.outcome] ?? ''),
      ),
    ),
  ].join('');
  const observed = finished.length
    ? `${counts} in ${finished.length} of ${trials.length} trials.${says}`
    : 'No trial finished.';
  const agree = failed.length === trials.length || (failed.length === 0 && finished.length === trials.length);
  const confidence: Confidence = agree && trials.length >= 3 ? 'high' : 'medium';
  const basis = `${trials.length} trial${trials.length > 1 ? 's' : ''}${agree ? ' with the same outcome' : ' with mixed outcomes'}, plus a control run without the fault${shared ? ', shared by the scenarios of this run' : ''}.`;
  if (failed.length)
    return {
      status: 'FAIL',
      confidence,
      basis,
      observed,
      ...(agree ? {} : { reason: `Failed in ${failed.length} of ${trials.length} trials.` }),
    };
  const unverified = { status: 'UNVERIFIED', confidence: 'low', basis, observed } as const;
  const broken = trials.find((t) => t.error)?.error;
  if (broken) return { ...unverified, reason: `${broken.code}: ${broken.message} Fix: ${broken.fix}` };
  if (refused.length)
    return {
      ...unverified,
      reason:
        'The app openly refused the second order. RaadKit does not know whether that is the rule. Fix: set expect.second to "refused" if one is the limit, or to "stored" if customers may order twice.',
    };
  return { status: 'PASS', confidence, basis, observed };
}

/**
 * A PASS means little if the count could never show a duplicate. Two separate orders prove that it can.
 * Returns the limitation to report, and the most that the result can be trusted.
 */
function sensitivity(spec: Scenario, second: Trial): { limit?: string; ceiling: Confidence } {
  if (!second.error && second.delta >= 2 * spec.expect.delta) return { ceiling: 'high' };
  if (!second.error && second.screens.at(-1) === 'error')
    return spec.expect.second === 'refused'
      ? { ceiling: 'high' }
      : {
          ceiling: 'medium',
          limit:
            'The app refused a second, separate order, so RaadKit could not show that the count can rise twice. If one is the limit, set expect.second to "refused".',
        };
  return {
    ceiling: 'low',
    limit: `RaadKit placed two separate orders and could not show that the count rises twice (${second.error ? second.error.code : records(second.delta)}). The count may be unable to show a duplicate. Check the probe, or run order-again.`,
  };
}

const LEVELS: Confidence[] = ['low', 'medium', 'high'];
const lower = (a: Confidence, b: Confidence) => LEVELS[Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b))]!;

export function fingerprint(spec: Scenario): string {
  const { scenario: _s, repeat: _r, screenshots: _p, ...shared } = spec;
  return createHash('sha256').update(JSON.stringify(shared)).digest('hex').slice(0, 16);
}

export interface RunOptions {
  projectDir: string;
  confirmedBy?: Confirmation;
  /** The app is RaadKit's own demo, so the .env files of the current folder do not belong to it. */
  ownApp?: boolean;
  onRecord?: (result: RunResult) => void;
}
export interface RunResult {
  record: ScenarioEvidence;
  folder: string;
}

async function checked(input: unknown): Promise<Scenario> {
  const spec = parseScenario(input);
  await assertLoopback(spec.target);
  if (spec.login) await assertLoopback(new URL(spec.login.url, spec.target).href);
  await assertLoopback(new URL(probeAddress(spec.probe), spec.target).href);
  return spec;
}

/** With several matching requests, RaadKit cannot tell which one to disturb. */
function ambiguity(baseline: Trial): Trial['error'] {
  const names = new Set(afterSubmit(baseline.writes).map((w) => w.operation ?? w.path));
  return names.size > 1
    ? {
        code: 'AMBIGUOUS_REQUEST',
        message: `One submit sent different requests that all match: ${[...names].join(', ')}. RaadKit cannot tell which one to disturb.`,
        fix: 'Name the one that stores the data, with a narrower request.path or with request.operation for GraphQL.',
      }
    : undefined;
}

/** Runs the trials of one scenario, side by side when they cannot affect each other. */
async function runTrials(
  browser: Browser,
  spec: Scenario,
  folder: string,
  matchedInControl: boolean,
): Promise<{ trials: Trial[]; discarded: Trial[] }> {
  const one = (i: number) =>
    trial(browser, spec, spec.scenario, {
      matchedInControl,
      ...(spec.screenshots ? { shot: join(folder, `trial-${i + 1}.png`) } : {}),
    });
  // Separate data and no shared account, so one trial cannot change the count or the basket of another.
  const isolated = !spec.login && JSON.stringify(spec.probe).includes('{{run}}');
  let discarded: Trial[] = [];
  if (isolated && spec.repeat > 1 && SIDE_BY_SIDE > 1) {
    const trials: Trial[] = [];
    let next = 0;
    const worker = async () => {
      while (next < spec.repeat) {
        const i = next++;
        trials[i] = await one(i);
      }
    };
    await Promise.all(Array.from({ length: SIDE_BY_SIDE }, worker));
    // Too many records in a trial's own data is proof. Anything else could be caused by the load, so try again.
    const doubtful = trials.some((t) =>
      t.error
        ? !SETTLED_ERRORS.includes(t.error.code as ErrorCode)
        : !['ok', 'too-many'].includes(outcomeOf(spec, spec.scenario, t)),
    );
    if (!doubtful) return { trials, discarded };
    discarded = trials;
  }
  const trials: Trial[] = [];
  for (let i = 0; i < spec.repeat && trials.at(-1)?.error?.code !== 'NO_TIMEOUT'; i++)
    trials.push(await one(i));
  return { trials, discarded };
}

/**
 * Runs several scenarios with the same steps. They share one browser, one control run and one check that the
 * count can show a duplicate. Each scenario gets its own record.
 */
export async function runScenarios(
  input: Record<string, unknown>,
  names: readonly string[],
  options: RunOptions,
): Promise<RunResult[]> {
  const specs = await Promise.all([...new Set(names)].map((scenario) => checked({ ...input, scenario })));
  const env = options.ownApp ? { liveKeys: [], remoteDatabases: [] } : scanEnv(options.projectDir);
  assertNoLiveKeys(env.liveKeys);

  const store = new Store(options.projectDir);
  const code = await codeState(options.projectDir);
  const browser = await launchBrowser();
  const browserVersion = `${browser.browserType().name()} ${browser.version()}`;
  const results: RunResult[] = [];
  try {
    const control = await trial(browser, specs[0]!, 'happy-path');
    const sentInControl = afterSubmit(control.writes).length;
    let second: Trial | undefined;
    let countCanRise = false;
    for (const spec of specs) {
      const id = newId('run');
      const createdAt = new Date().toISOString();
      const fault = FAULTS[spec.scenario];
      const unclear = fault && healthy(spec, control) ? ambiguity(control) : undefined;
      const baseline = unclear ? { ...control, error: unclear } : control;
      const { trials, discarded } = healthy(spec, baseline)
        ? await runTrials(browser, spec, store.open(id), sentInControl > 0)
        : { trials: [], discarded: [] };
      const conclusion = conclude(spec, baseline, trials, specs.length > 1);

      countCanRise ||= [...trials, ...discarded].some((t) => t.delta > spec.expect.delta);
      let limit: string | undefined;
      const needsProof =
        conclusion.status === 'PASS' &&
        spec.expect.delta > 0 &&
        !['happy-path', 'order-again'].includes(spec.scenario);
      const placed = needsProof && !countCanRise && !second;
      if (placed) second = await trial(browser, spec, 'order-again');
      if (needsProof && !countCanRise && second) {
        const check = sensitivity(spec, second);
        limit = check.limit;
        conclusion.confidence = lower(conclusion.confidence, check.ceiling);
      }

      const made = [
        ...(results.length ? [] : [control]),
        ...trials,
        ...discarded,
        ...(placed ? [second!] : []),
      ];
      const created = made.reduce((sum, t) => sum + Math.max(0, t.delta), 0);
      const watched = spec.settled.quietMs / 1000;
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
        expected: `${records(wanted(spec, spec.scenario))} in total. ${DESCRIPTIONS[spec.scenario]}`,
        baseline,
        trials,
        ...(needsProof && !countCanRise && second ? { secondOrder: second } : {}),
        ...(options.confirmedBy ? { confirmedBy: options.confirmedBy } : {}),
        ...conclusion,
        limitations: [
          ...(limit ? [limit] : []),
          ...(env.remoteDatabases.length
            ? [
                `${env.remoteDatabases.join(', ')} in the .env files points to a database on another computer. Make sure it is a test database.`,
              ]
            : []),
          'RaadKit cannot tell whether the running app was built from the current code. Restart it after changes.',
          `The app keeps the ${created} test record${created === 1 ? '' : 's'} created by this run.`,
          watched
            ? `RaadKit stopped watching after ${watched} s without a matching request. A later retry would not be seen. Raise settled.quietMs if the app retries later.`
            : 'RaadKit did not wait for late retries, because settled.quietMs is 0.',
          ...(fault?.startsWith('error')
            ? ['The error reply was simulated by RaadKit. The real server did not fail.']
            : []),
          ...(fault === 'offline' ? ['WebSocket connections stay open while RaadKit is offline.'] : []),
          ...(discarded.length
            ? [
                'The trials first ran side by side and did not go well, so they were repeated one at a time. Only the repeat counts.',
              ]
            : []),
          ...(fault && sentInControl > 1
            ? [`One submit sent ${sentInControl} matching requests. Only the first was disturbed.`]
            : []),
          ...(spec.scenario === 'order-again'
            ? []
            : [
                'This does not check that a second order that the customer wants is still accepted. The order-again scenario does.',
              ]),
          'Only the browser was observed. Calls the server makes to other systems are not visible.',
          ...(code.tree === null ? ['This project is not in git, so the code version is unknown.'] : []),
        ],
      };
      const folder = store.save(record, {
        'report.md': runReport(record),
        'scenario.json': `${JSON.stringify(record.spec, null, 2)}\n`,
      });
      const result = { record, folder };
      results.push(result);
      options.onRecord?.(result);
    }
  } finally {
    await browser.close();
  }
  return results;
}

export async function runScenario(input: unknown, options: RunOptions): Promise<RunResult> {
  const { scenario } = await checked(input);
  return (await runScenarios(input as Record<string, unknown>, [scenario], options))[0]!;
}

/** Plays one trial slowly in a visible browser. It is never saved, because the slower timing is not evidence. */
export async function showScenario(
  input: Record<string, unknown>,
  scenario: string,
  options: { projectDir: string },
): Promise<{ trial: Trial; expected: number }> {
  const spec = await checked({ ...input, scenario });
  assertNoLiveKeys(scanEnv(options.projectDir).liveKeys);
  const browser = await launchBrowser(true);
  try {
    return { trial: await trial(browser, spec, spec.scenario), expected: wanted(spec, spec.scenario) };
  } finally {
    await browser.close();
  }
}
