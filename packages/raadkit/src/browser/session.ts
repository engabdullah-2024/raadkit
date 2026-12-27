import type { Browser, BrowserContext, Page, Request, Route } from 'playwright-core';
import { RaadError } from '../errors.js';
import { assertLoopback, isLoopbackHost } from '../engine/guard.js';
import { hostedError, hostedHeader } from '../engine/live.js';
import {
  countAt,
  fillTemplate,
  matchPath,
  probeAddress,
  type Scenario,
  type Step,
} from '../engine/schema.js';
import type { WriteEvent } from '../evidence/types.js';
import { inspect, type Payload } from './payload.js';

export type { Browser };
export type Fault =
  | 'drop-response'
  | 'drop-request'
  /** The reply arrives late. */
  | 'hold-response'
  /** The reply never arrives, so only the app can end the wait. */
  | 'hang'
  | 'error-before-save'
  | 'error-after-save'
  | 'offline'
  | null;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const STEP_TIMEOUT = 5_000;
/** Long enough for a slow computer or a message that covers the button for a while. */
const BUTTON_TIMEOUT = 10_000;
/** How long a slow reply is held back, counted from the request. */
const HOLD = 3_000;
/** When an impatient user clicks again. */
const IMPATIENT = 1_000;
const OFFLINE = 2_500;

export async function launchBrowser(show = false): Promise<Browser> {
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    throw new RaadError(
      'DEPENDENCY_MISSING',
      'playwright-core is not installed next to RaadKit.',
      'Reinstall the plugin: claude plugin uninstall raadkit@raadkit-marketplace, then install it again.',
    );
  }
  // Second line of defence: even if a request escapes interception, other hosts do not resolve.
  const args = [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.*, EXCLUDE [::1]',
  ];
  if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox');
  const custom = process.env['RAADKIT_BROWSER'];
  const choices = custom ? [{ executablePath: custom }] : [{ channel: 'chrome' }, { channel: 'msedge' }, {}];
  for (const choice of choices) {
    try {
      return await chromium.launch({ ...choice, args, ...(show ? { headless: false, slowMo: 700 } : {}) });
    } catch {
      // Try the next installed browser.
    }
  }
  throw new RaadError(
    'BROWSER_MISSING',
    custom ? `Could not start the browser at ${custom}.` : 'No usable Chrome, Edge or Chromium was found.',
    'Install Google Chrome, set RAADKIT_BROWSER to a Chromium-based browser, or run: npx playwright-core@1.66.1 install chromium',
  );
}

const pageOf = (request: Request): Page | null => {
  try {
    return request.frame().page();
  } catch {
    return null; // The request does not belong to a page yet.
  }
};

/** An error that RaadKit makes up. It is readable by an app that calls an API on another port. */
const simulated = (request: Request, status: number) => ({
  status,
  headers: {
    'content-type': 'application/json',
    'access-control-allow-origin': request.headers()['origin'] ?? '*',
    'access-control-allow-credentials': 'true',
  },
  body: '{"error":"Simulated by RaadKit"}',
});

/** One isolated browser context. Cookies, storage and cache start empty and are discarded. */
export class Session {
  readonly writes: WriteEvent[] = [];
  readonly consoleErrors: string[] = [];
  readonly blockedHosts = new Set<string>();
  readonly secrets: string[] = [];
  /** The write that the fault was applied to. */
  disturbed: WriteEvent | null = null;
  private submittedAt = 0;
  private inFlight = 0;
  private escaped: string | null = null;
  private hosted: string | null = null;
  private offline = false;
  private hung: Request | null = null;
  private readonly cancelled = new WeakSet<Request>();
  /** The tab that counts records on a page. Its own requests are not part of the test. */
  private counting: Page | null = null;

  private constructor(
    private readonly context: BrowserContext,
    private readonly page: Page,
    private readonly spec: Scenario,
    private readonly run: string,
    private readonly fault: Fault,
  ) {}

  static async open(browser: Browser, spec: Scenario, run: string, fault: Fault): Promise<Session> {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
    const session = new Session(context, await context.newPage(), spec, run, fault);
    session.page.setDefaultTimeout(STEP_TIMEOUT);
    await context.route('**/*', (route) => session.handle(route).catch(() => {}));
    await context.routeWebSocket(/.*/, (ws) => {
      if (isLoopbackHost(new URL(ws.url()).hostname)) ws.connectToServer();
      else {
        session.blockedHosts.add(new URL(ws.url()).hostname);
        void ws.close();
      }
    });
    context.on('request', (r) => {
      const url = new URL(r.url());
      if (r.redirectedFrom() && /^https?:$/.test(url.protocol) && !isLoopbackHost(url.hostname))
        session.escaped = url.hostname;
    });
    context.on('requestfailed', (r) => session.cancelled.add(r));
    context.on('response', (r) => {
      if (isLoopbackHost(new URL(r.url()).hostname || 'localhost'))
        session.hosted ??= hostedHeader(r.headers());
    });
    session.page.on('console', (m) => {
      if (m.type() === 'error' && session.consoleErrors.length < 20)
        session.consoleErrors.push(m.text().slice(0, 300));
    });
    session.page.on('dialog', (d) => void d.accept().catch(() => {}));
    return session;
  }

  /** Returns details when this is the kind of write the scenario describes. */
  private asWrite(request: Request): Payload | null {
    const { method, path, operation } = this.spec.request;
    if (request.method() !== method || !matchPath(path, new URL(request.url()).pathname)) return null;
    const payload = inspect(request);
    if (operation) return payload.operations.includes(operation) ? payload : null;
    return payload.readOnly ? null : payload;
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !isLoopbackHost(url.hostname)) {
      this.blockedHosts.add(url.hostname);
      return route.abort('blockedbyclient');
    }
    if (this.counting && pageOf(request) === this.counting) return route.continue();
    const payload = this.asWrite(request);
    if (!payload) return this.offline ? route.abort('internetdisconnected') : route.continue();

    const { operations, idempotencyKey, keyIn } = payload;
    const event: WriteEvent = {
      method: request.method(),
      path: url.pathname,
      outcome: 'pending',
      serverStatus: null,
      idempotencyKey,
      ...(keyIn ? { keyIn } : {}),
      ...(operations.length ? { operation: operations.join('+') } : {}),
      ...(this.submittedAt ? { sentMs: Date.now() - this.submittedAt } : { beforeSubmit: true }),
    };
    this.writes.push(event);
    this.inFlight++;
    try {
      if (this.offline) {
        this.disturbed ??= event;
        event.outcome = 'offline';
        return await route.abort('internetdisconnected');
      }
      const armed = this.fault !== 'offline' && this.submittedAt && !this.disturbed ? this.fault : null;
      if (armed) this.disturbed = event;
      if (armed === 'drop-request') {
        event.outcome = 'request-dropped';
        return await route.abort('connectionreset');
      }
      if (armed === 'error-before-save') {
        event.outcome = armed;
        return await route.fulfill(simulated(request, 503));
      }
      const started = Date.now();
      const response = await route.fetch({ maxRedirects: 0, timeout: this.spec.settled.timeoutMs });
      event.serverStatus = response.status();
      this.hosted ??= hostedHeader(response.headers());
      if (armed === 'drop-response') {
        event.outcome = 'response-dropped';
        return await route.abort('connectionreset');
      }
      if (armed === 'error-after-save') {
        event.outcome = armed;
        return await route.fulfill(simulated(request, 500));
      }
      if (armed === 'hang') {
        event.outcome = 'response-held';
        this.hung = request;
        return; // Left without an answer until the browser context closes.
      }
      if (armed === 'hold-response') {
        event.outcome = 'response-held';
        await pause(HOLD - (Date.now() - started));
      } else event.outcome = 'delivered';
      await route.fulfill({ response });
    } catch {
      event.outcome = 'failed';
      await route.abort('failed').catch(() => {});
    } finally {
      this.inFlight--;
    }
  }

  private checkEscape(): void {
    if (this.escaped)
      throw new RaadError(
        'REDIRECT_BLOCKED',
        `The app redirected to ${this.escaped}, which is outside this computer. The browser was not allowed to reach it.`,
        'Use local or test settings so the flow stays on localhost.',
      );
  }

  /** Stops as soon as a reply shows that part of this "local" app is hosted somewhere else. */
  checkLive(): void {
    if (this.hosted) throw hostedError(this.hosted);
  }

  async goto(raw: string): Promise<void> {
    const url = await assertLoopback(fillTemplate(raw, this.run));
    try {
      await this.page.goto(url.href, { waitUntil: 'load', timeout: 20_000 });
    } catch {
      this.checkEscape();
      throw new RaadError(
        'TARGET_UNREACHABLE',
        `Could not open ${url.origin}${url.pathname}.`,
        'Start the app and check the URL.',
      );
    }
    this.checkEscape();
  }

  async login(): Promise<void> {
    if (!this.spec.login) return;
    await this.goto(this.spec.login.url);
    await this.steps(this.spec.login.steps);
    await this.step({ waitFor: this.spec.login.done });
  }

  prepare = () => this.steps(this.spec.prepare);

  private async steps(steps: readonly Step[]): Promise<void> {
    for (const step of steps) await this.step(step);
  }

  private async step(step: Step): Promise<void> {
    const value = (v: string | { env: string }) => {
      if (typeof v === 'string') return fillTemplate(v, this.run);
      const secret = process.env[v.env];
      if (!secret)
        throw new RaadError(
          'INVALID_INPUT',
          `The environment variable ${v.env} is not set.`,
          `Set ${v.env} before starting Claude Code or the CLI.`,
        );
      this.secrets.push(secret);
      return secret;
    };
    try {
      if ('fill' in step) await this.page.locator(step.fill).fill(value(step.value));
      else if ('click' in step) await this.page.locator(step.click).click();
      else if ('check' in step) await this.page.locator(step.check).check();
      else if ('select' in step)
        await this.page.locator(step.select).selectOption(fillTemplate(step.value, this.run));
      else if ('press' in step) await this.page.locator(step.press).press(step.key);
      else await this.page.locator(step.waitFor).first().waitFor();
    } catch (error) {
      if (error instanceof RaadError) throw error;
      this.checkEscape();
      const [action, target] = Object.entries(step)[0]!;
      throw new RaadError(
        'STEP_FAILED',
        `Could not ${action} "${String(target)}".`,
        'Check that the selector matches one visible element on the page.',
      );
    }
  }

  /** Clicks submit as a user would, once the button can be used. Returns false if it never can. */
  async submit(times: 1 | 2 = 1): Promise<boolean> {
    const button = this.page.locator(this.spec.submit);
    try {
      // Wait for the button first, so that requests sent in the meantime do not count as the submit.
      await button.click({ trial: true, timeout: BUTTON_TIMEOUT });
      this.submittedAt ||= Date.now();
      await button.click({ clickCount: times, timeout: BUTTON_TIMEOUT });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Tries again after an error, as a patient user would.
   * "recovered": the app reached success by itself first. "unavailable": the button is disabled or gone.
   */
  async retry(): Promise<'sent' | 'recovered' | 'unavailable'> {
    const button = this.page.locator(this.spec.submit);
    const deadline = Date.now() + BUTTON_TIMEOUT;
    while (Date.now() < deadline) {
      const ready = await button.click({ trial: true, timeout: 1_000 }).then(
        () => true,
        () => false,
      );
      // Clicking now would place a new order, not retry the old one.
      if ((await this.screen()) === 'success') return 'recovered';
      if (!ready) continue;
      try {
        await button.click({ timeout: 3_000 });
        return 'sent';
      } catch {
        // It stopped being usable in between. Look again.
      }
    }
    const usable = await button.isEnabled({ timeout: 1_000 }).catch(() => false);
    if (!usable || !(await button.isVisible().catch(() => false))) return 'unavailable';
    throw new RaadError(
      'STEP_FAILED',
      `Could not click "${this.spec.submit}" again within ${BUTTON_TIMEOUT / 1_000} s, although it looks usable. The retry was not tested.`,
      'Check whether something covers the button after an error, or run again on a less busy computer.',
    );
  }

  /** Waits for the first write after the submit. Some apps show success first and send later. */
  async disturb(writesBefore: number): Promise<boolean> {
    const deadline = Date.now() + 1_500;
    while (this.writes.length === writesBefore && Date.now() < deadline) await pause(25);
    if (!this.disturbed) await this.watch();
    return !!this.disturbed;
  }

  /** Clicks again while the first reply is still on its way. Returns false if the button does not allow it. */
  async clickImpatiently(): Promise<boolean> {
    await pause(IMPATIENT - (Date.now() - this.submittedAt));
    if ((await this.screen()) === 'success') return false;
    return this.page
      .locator(this.spec.submit)
      .click({ timeout: 1_000 })
      .then(
        () => true,
        () => false,
      );
  }

  /** Waits until the app stops waiting for a reply that never comes: it cancels the request or shows an error. */
  async givesUp(): Promise<boolean> {
    const deadline = Date.now() + this.spec.settled.giveUpMs;
    while (Date.now() < deadline) {
      if (this.hung && (this.cancelled.has(this.hung) || (await this.screen()) === 'error')) {
        this.disturbed!.outcome = 'timed-out';
        return true;
      }
      // The server refused the data, so there is nothing to wait for.
      if (this.disturbed && this.inFlight === 0 && !this.hung) return true;
      await pause(50);
    }
    return false;
  }

  /** Cuts the connection for every request of the page, and tells the page that it is offline. */
  async goOffline(): Promise<void> {
    this.offline = true;
    await this.context.setOffline(true);
  }

  async stayOffline(): Promise<'success' | 'error' | null> {
    await pause(OFFLINE);
    const seen = await this.screen();
    this.offline = false;
    await this.context.setOffline(false);
    return seen;
  }

  async reload(): Promise<void> {
    await this.page.reload({ waitUntil: 'load' });
  }

  private visible = async (selector: string): Promise<boolean> =>
    (await this.page
      .locator(selector)
      .filter({ visible: true })
      .count()
      .catch(() => 0)) > 0;

  async screen(): Promise<'success' | 'error' | null> {
    if (await this.visible(this.spec.settled.success)) return 'success';
    return (await this.visible(this.spec.settled.error)) ? 'error' : null;
  }

  /** Waits until writes finish and the page shows a stable success or error. */
  async settle(writesBefore: number): Promise<'success' | 'error'> {
    const start = Date.now();
    const deadline = start + this.spec.settled.timeoutMs + (this.fault === 'hold-response' ? HOLD : 0);
    while (this.writes.length === writesBefore && Date.now() < start + 1_500) await pause(25);
    while (Date.now() < deadline) {
      this.checkEscape();
      const seen = this.inFlight === 0 ? await this.screen() : null;
      if (seen) {
        await pause(150);
        if (this.inFlight === 0 && (await this.screen()) === seen) return seen;
      } else await pause(50);
    }
    throw new RaadError(
      'SETTLE_TIMEOUT',
      'The page showed neither the success nor the error element in time.',
      'Check settled.success and settled.error, or raise settled.timeoutMs. Forms that submit by full page load are not supported yet.',
    );
  }

  /** Keeps watching for late retries. Returns false if matching requests never stop. */
  async watch(): Promise<boolean> {
    const { quietMs, timeoutMs } = this.spec.settled;
    const deadline = Date.now() + quietMs + timeoutMs;
    let seen = this.writes.length;
    let since = Date.now();
    while (Date.now() - since < quietMs) {
      if (Date.now() > deadline) return false;
      await pause(50);
      if (this.inFlight === 0 && this.writes.length === seen) continue;
      seen = this.writes.length;
      since = Date.now();
    }
    return true;
  }

  private async readProbe(): Promise<number> {
    const { probe, target } = this.spec;
    const url = await assertLoopback(new URL(fillTemplate(probeAddress(probe), this.run), target).href);
    const fail = (why: string) =>
      new RaadError(
        'PROBE_FAILED',
        `The state probe ${url.pathname} ${why}.`,
        'Use a GET endpoint that returns JSON, or a page that lists the stored records. It shares the login of the browser session.',
      );
    const redirected = () => fail('redirected, which often means a login is needed');
    if ('page' in probe) {
      const tab = await this.context.newPage();
      this.counting = tab;
      try {
        const response = await tab.goto(url.href, { waitUntil: 'load', timeout: 20_000 }).catch(() => null);
        this.checkEscape();
        if (!response) throw fail('could not be opened');
        if (new URL(tab.url()).pathname !== url.pathname) throw redirected();
        if (!response.ok()) throw fail(`returned HTTP ${response.status()}`);
        if (probe.ready)
          await tab
            .locator(probe.ready)
            .first()
            .waitFor({ timeout: 10_000 })
            .catch(() => {
              throw fail(`never showed "${probe.ready}"`);
            });
        // Dev servers keep a connection open, so an idle network is a hint and not a requirement.
        else await tab.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
        const rows = tab
          .locator(probe.rows)
          .filter({ visible: true, ...(probe.text ? { hasText: fillTemplate(probe.text, this.run) } : {}) });
        return await rows.count();
      } finally {
        this.counting = null;
        await tab.close().catch(() => {});
      }
    }
    const response = await this.context.request
      .get(url.href, { maxRedirects: 0, timeout: 10_000 })
      .catch(() => {
        throw fail('could not be reached');
      });
    this.hosted ??= hostedHeader(response.headers());
    if (response.status() >= 300 && response.status() < 400) throw redirected();
    if (!response.ok()) throw fail(`returned HTTP ${response.status()}`);
    const body: unknown = await response.json().catch(() => {
      throw fail('did not return JSON');
    });
    return countAt(body, probe.count);
  }

  /** Reads until two values agree, so slow writes are not missed. */
  async probe(): Promise<number> {
    let last = await this.readProbe();
    for (let i = 0; i < 8; i++) {
      await pause(200);
      const next = await this.readProbe();
      if (next === last) return next;
      last = next;
    }
    throw new RaadError(
      'PROBE_FAILED',
      'The stored count kept changing.',
      'Filter the probe with {{run}} so other activity does not affect it.',
    );
  }

  async pageText(): Promise<string> {
    const parts = await Promise.all(
      [this.spec.settled.success, this.spec.settled.error].map(async (s) =>
        (await this.visible(s))
          ? this.page
              .locator(s)
              .filter({ visible: true })
              .first()
              .innerText()
              .catch(() => '')
          : '',
      ),
    );
    return parts.filter(Boolean).join(' | ').slice(0, 300);
  }

  async screenshot(path: string): Promise<void> {
    await this.page.screenshot({ path, mask: [this.page.locator('input[type=password]')] });
  }

  close = () => this.context.close();
}
