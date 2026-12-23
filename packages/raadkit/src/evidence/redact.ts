import { homedir } from 'node:os';

const HIDDEN = '[redacted]';
const NAME = String.raw`[\w-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|authorization|credential|session|private[_-]?key)[\w-]*`;
const RULES: [RegExp, string][] = [
  [/\b((?:set-)?cookie\s*[:=]\s*)[^\r\n]+/gi, `$1${HIDDEN}`],
  [/\b(authorization\s*[:=]\s*)[^\r\n,}]+/gi, `$1${HIDDEN}`],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, HIDDEN],
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)[^\s@/]+@/gi, `$1${HIDDEN}@`],
  [new RegExp(String.raw`(["']?${NAME}["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s&,;}]+)`, 'gi'), `$1${HIDDEN}`],
  [/\b(?:sk|pk|rk)[-_][\w-]{16,}/g, HIDDEN],
  [
    /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|npm_\w{30,})/g,
    HIDDEN,
  ],
];
const EMAIL = /[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g;
const RESERVED = /(^|\.)(example\.(com|org|net)|test|example|invalid|localhost)$/i;

function passesLuhn(digits: string): boolean {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  });
  return sum % 10 === 0;
}

/** Best effort. Unusual secrets can still get through, so bodies and headers are never stored at all. */
export function redact(text: string, known: readonly string[] = []): string {
  let out = text;
  for (const secret of known) {
    if (!secret) continue;
    for (const form of [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)])
      out = out.replaceAll(form, HIDDEN);
  }
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  out = out.replace(EMAIL, (all, domain: string) => (RESERVED.test(domain) ? all : HIDDEN));
  out = out.replace(/\b\d(?:[ -]?\d){14,18}\b/g, (all) =>
    passesLuhn(all.replace(/\D/g, '')) ? HIDDEN : all,
  );
  const home = homedir();
  return home.length > 3 ? out.replaceAll(home, '~') : out;
}

export function redactDeep<T>(input: T, known: readonly string[] = []): T {
  if (typeof input === 'string') return redact(input, known) as T;
  if (Array.isArray(input)) return input.map((v) => redactDeep(v, known)) as T;
  if (input && typeof input === 'object')
    return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, redactDeep(v, known)])) as T;
  return input;
}
