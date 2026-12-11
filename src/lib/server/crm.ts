// Server-only BottleCRM leads client. Reads the bearer token from private env, so never import
// this from client code.
import { env } from '$env/dynamic/private';
import type { InterestInput } from '$lib/schemas/interest';

type Fetch = typeof fetch;

const TIMEOUT_MS = 8_000;
const MAX_LOGGED_BODY = 500;

// ─────────────────────────────
// Errors
// ─────────────────────────────

export class CrmError extends Error {
  readonly status: number;
  readonly body: unknown;

  /** `status` 0 means no HTTP response at all: network failure or timeout (see `cause`). */
  constructor(status: number, body: unknown, options?: ErrorOptions) {
    super(status === 0 ? 'CRM unreachable' : `CRM responded ${status}`, options);
    this.name = 'CrmError';
    this.status = status;
    this.body = body;
  }

  /** Our token or scope is wrong. A visitor retrying will not help; someone has to fix config. */
  get misconfigured() {
    return this.status === 401 || this.status === 403;
  }

  /** Network failure, timeout, rate limit or a CRM-side fault: worth retrying later. */
  get transient() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

// ─────────────────────────────
// Types
// ─────────────────────────────

export interface ContactSubmission {
  first: string;
  last: string;
  email: string;
  phone?: string;
  org?: string;
  type?: string;
  message: string;
}

export interface CreateLeadPayload {
  title: string;
  first_name: string;
  last_name?: string;
  email: string;
  phone?: string;
  status: 'new';
  source: 'website_form';
  custom_fields: Record<string, string | number | boolean>;
}

export interface BottleCrmLead {
  id: string;
  title: string;
  first_name: string;
  last_name: string;
  email: string;
  status: string;
  source: string;
  custom_fields: Record<string, unknown>;
  created_at: string;
}

// ─────────────────────────────
// Transport
// ─────────────────────────────

function config() {
  const { CRM_URL, CRM_TOKEN } = env;
  if (!CRM_URL || !CRM_TOKEN) throw new Error('CRM_URL and CRM_TOKEN must be set');

  const base = new URL(CRM_URL);
  const isLocal = base.hostname === 'localhost' || base.hostname === '127.0.0.1';
  if (base.protocol !== 'https:' && !isLocal) throw new Error('CRM_URL must use https');

  return { base, token: CRM_TOKEN };
}

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON (usually a proxy error page). Keep a bounded sample for the logs.
    return text.slice(0, MAX_LOGGED_BODY);
  }
}

async function post<T>(path: string, body: unknown, fetchFn: Fetch): Promise<T> {
  const { base, token } = config();

  let res: Response;
  let text: string;
  try {
    res = await fetchFn(new URL(path, base), {
      method: 'POST',
      // Never follow a redirect with our bearer token attached.
      redirect: 'error',
      // Covers connecting and reading the body.
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json'
      },
      body: JSON.stringify(body)
    });
    text = await res.text();
  } catch (cause) {
    throw new CrmError(0, null, { cause });
  }

  const data = parseBody(text);
  if (!res.ok) throw new CrmError(res.status, data);
  return data as T;
}

// ─────────────────────────────
// Payload mapping
// ─────────────────────────────

const TYPE_LABELS: Record<string, string> = {
  'Operator / Sacco Demo': 'Operator Demo',
  'Partnership Enquiry': 'Partnership Enquiry',
  'Press / Media': 'Press Enquiry',
  'Technical Support': 'Technical Support',
  'API / Developer Access': 'API Access Request',
  'Rider Question': 'Rider Question',
  Other: 'General Enquiry'
};

/** Collapse whitespace (including newlines) and cap length, for values that become a title. */
function oneLine(value: string, max = 160) {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** "Wanjiku Kamau" -> first "Wanjiku", last "Kamau"; a single word is all first name. */
function splitName(full: string) {
  const [first = '', ...rest] = full.trim().split(/\s+/);
  return { first_name: first, last_name: rest.join(' ') };
}

export function toLeadPayload(s: ContactSubmission, ip: string): CreateLeadPayload {
  const label = TYPE_LABELS[s.type ?? ''] ?? 'Website Enquiry';
  const who = s.org || `${s.first} ${s.last}`;

  return {
    title: `${label} — ${oneLine(who)}`,
    first_name: s.first,
    last_name: s.last,
    email: s.email,
    phone: s.phone || undefined,
    status: 'new',
    source: 'website_form',
    custom_fields: {
      enquiry_type: s.type || 'unknown',
      organisation: s.org || '',
      message: s.message,
      source_page: '/contact_us',
      ip_address: ip,
      submitted_at: new Date().toISOString(),
      has_phone: Boolean(s.phone)
    }
  };
}

function toInterestPayload(d: InterestInput, ip: string): CreateLeadPayload {
  const { first_name, last_name } = splitName(d.full_name);

  return {
    title: `Pilot Early Access — ${oneLine(d.sacco_name)}`,
    first_name,
    ...(last_name && { last_name }),
    email: d.email,
    status: 'new',
    source: 'website_form',
    custom_fields: {
      enquiry_type: 'Pilot early access',
      organisation: d.sacco_name,
      source_page: '/landing',
      ip_address: ip,
      submitted_at: new Date().toISOString(),
      // Only the optional answers the visitor actually gave.
      ...Object.fromEntries(
        Object.entries({ fleet_size: d.fleet_size, role: d.role, corridor: d.corridor }).filter(
          ([, v]) => v !== ''
        )
      )
    }
  };
}

// ─────────────────────────────
// Operations
// ─────────────────────────────

function assertLead(data: unknown): BottleCrmLead {
  if (typeof data === 'object' && data !== null && typeof (data as { id?: unknown }).id === 'string') {
    return data as BottleCrmLead;
  }
  // 2xx without a lead id means something other than the API answered (a proxy, a login page).
  throw new CrmError(502, data);
}

/** Contact form -> lead. Throws CrmError on any failure. */
export async function createLead(
  sanitized: ContactSubmission,
  ip: string,
  fetchFn: Fetch = fetch
): Promise<BottleCrmLead> {
  return assertLead(await post('/api/leads/', toLeadPayload(sanitized, ip), fetchFn));
}

/** Pilot signup -> lead. Throws CrmError on any failure. */
export async function createInterestLead(
  data: InterestInput,
  ip: string,
  fetchFn: Fetch = fetch
): Promise<BottleCrmLead> {
  return assertLead(await post('/api/leads/', toInterestPayload(data, ip), fetchFn));
}

/**
 * Open leads that already match this email. POST /api/leads/duplicates/ writes nothing and keeps
 * the address out of URLs and access logs; the token needs leads:read (django-crm 1.13.0+).
 */
export async function findLeadsByEmail(email: string, fetchFn: Fetch = fetch): Promise<unknown[]> {
  const data = await post<unknown>('/api/leads/duplicates/', { email }, fetchFn);
  if (Array.isArray(data)) return data;
  const obj = data as { results?: unknown[]; duplicates?: unknown[] } | null;
  return obj?.results ?? obj?.duplicates ?? [];
}
