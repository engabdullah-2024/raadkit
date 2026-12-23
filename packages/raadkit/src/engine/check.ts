import { launchBrowser } from '../browser/session.js';
import { errorText } from '../errors.js';
import { assertLoopback } from './guard.js';

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

/** Readiness checks shared by raadkit_check and raadkit doctor. */
export async function checkEnvironment(target?: string): Promise<Check[]> {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  const nodeOk = major > 22 || (major === 22 && minor >= 13);
  const checks: Check[] = [
    {
      name: 'Node.js',
      ok: nodeOk,
      detail: nodeOk ? process.version : `${process.version} is too old. Fix: install Node 22.13 or later.`,
    },
  ];
  try {
    const browser = await launchBrowser();
    checks.push({ name: 'Browser', ok: true, detail: `Chromium-based, version ${browser.version()}` });
    await browser.close();
  } catch (error) {
    checks.push({ name: 'Browser', ok: false, detail: errorText(error) });
  }
  if (target) {
    try {
      const url = await assertLoopback(target);
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5_000) }).catch(
        () => null,
      );
      checks.push({
        name: 'Target',
        ok: !!response,
        detail: response
          ? `${url.origin} answered HTTP ${response.status}`
          : `${url.origin} did not answer. Fix: start the app.`,
      });
    } catch (error) {
      checks.push({ name: 'Target', ok: false, detail: errorText(error) });
    }
  }
  return checks;
}

export const formatChecks = (checks: Check[]) =>
  checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`).join('\n');
