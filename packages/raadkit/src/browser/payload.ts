import { createHash } from 'node:crypto';
import type { Request } from 'playwright-core';
import type { WriteEvent } from '../evidence/types.js';

const KEY_HEADERS = ['idempotency-key', 'x-idempotency-key'];
const KEY_FIELD =
  /^(x[-_]?)?(idempotency[-_]?(key|token|id)|idempotent[-_]?key|client[-_]?(mutation|request|order|reference)[-_]?id|request[-_]?(id|token|key)|dedupe?(lication)?[-_]?(key|id))$/i;
// Finds a mutation or a query at the top level of a GraphQL document.
const MUTATION = /(?:^|[}\s])mutation\b[^{]*\{/;
const QUERY = /^\s*(?:(?:query|fragment)\b[^{]*)?\{/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function parseBody(request: Request): unknown {
  const text = request.postData();
  if (!text || text.length > 1_000_000) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return /urlencoded/.test(request.headers()['content-type'] ?? '')
      ? Object.fromEntries(new URLSearchParams(text))
      : null;
  }
}

function findKey(value: unknown, depth = 0): string | null {
  if (!isObject(value) || depth > 4) return null;
  for (const [name, v] of Object.entries(value))
    if (KEY_FIELD.test(name) && (typeof v === 'string' || typeof v === 'number') && String(v))
      return String(v);
  for (const v of Object.values(value)) {
    const found = findKey(v, depth + 1);
    if (found) return found;
  }
  return null;
}

export interface Payload extends Pick<WriteEvent, 'idempotencyKey' | 'keyIn'> {
  /** GraphQL operation names in this request. A batch can hold several. */
  operations: string[];
  /** True when the request only reads through GraphQL. */
  readOnly: boolean;
}

/** Reads what RaadKit needs from a request. The body itself is never kept. */
export function inspect(request: Request): Payload {
  const body = parseBody(request);
  const parts = (Array.isArray(body) ? body : [body]).filter(isObject).map((part) => {
    const document = typeof part['query'] === 'string' ? part['query'] : '';
    const mutates = MUTATION.test(document);
    const reads = !mutates && QUERY.test(document);
    const named = part['operationName'] ?? /\bmutation\s+(\w+)/.exec(document)?.[1];
    const name = typeof named === 'string' && /^\w{1,100}$/.test(named) ? named : null;
    return { reads, name: name ?? (mutates ? 'unnamed mutation' : null) };
  });
  const headers = request.headers();
  const header = KEY_HEADERS.map((h) => headers[h]).find(Boolean);
  const key = header ?? findKey(body);
  return {
    operations: parts.flatMap((p) => (p.name && !p.reads ? [p.name] : [])),
    readOnly: parts.length > 0 && parts.every((p) => p.reads),
    idempotencyKey: key ? createHash('sha256').update(key).digest('hex').slice(0, 8) : null,
    ...(key ? { keyIn: header ? 'header' : 'body' } : {}),
  };
}
