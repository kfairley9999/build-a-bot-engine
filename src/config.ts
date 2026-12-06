/**
 * Tenant (client) configuration: the single source of truth for one business.
 * Everything the assistant is allowed to say comes from here.
 */

export type Temperature = 'hot' | 'warm' | 'nurture' | 'out';

export interface QuestionOption {
  label: string;
  /** Optional lead-scoring tag for this answer. */
  tag?: Temperature;
}

export interface QualifyingQuestion {
  id: string;
  /** Short label used on the dashboard and in emails, e.g. "Project size". */
  label: string;
  /** How the assistant asks it, e.g. "Roughly how big is the space?" */
  ask: string;
  /** If present, the answer must match one of these (tap-to-answer chips in the widget). */
  options?: QuestionOption[];
  required?: boolean;
}

export interface TenantConfig {
  id: string;
  active?: boolean;
  /** Demo tenants never email the visitor and show a DEMO badge. */
  demo?: boolean;
  business: {
    name: string;
    shortName?: string;
    phone?: string;
    email?: string;
    website?: string;
    serviceArea: string;
    hours: string;
    timezone: string;
  };
  assistant: {
    name: string;
    greeting: string;
    /** Who takes over, e.g. "the owner" or "a licensed agent". */
    humanTitle: string;
    tone?: string;
  };
  services: { name: string; description?: string }[];
  faqs: { q: string; a: string }[];
  /** The ONLY pricing facts the assistant may state. Leave empty to never discuss numbers. */
  pricingNotes?: string;
  /** Other true facts: warranty terms, licensing, payment methods, etc. */
  facts?: string[];
  /** Phrases the assistant must never say. */
  doNotSay?: string[];
  qualifyingQuestions: QualifyingQuestion[];
  booking: {
    /** Calendly / Cal.com / Google Calendar appointment page URL. */
    url?: string;
    /** What gets booked, e.g. "free on-site estimate". */
    label: string;
  };
  notify: {
    ownerEmail: string;
    ccEmails?: string[];
    /** Slack or Discord incoming-webhook URL (or any JSON webhook: Zapier, Make, n8n). */
    webhookUrl?: string;
    /** ntfy.sh topic for free phone push notifications. Keep it long and secret. */
    ntfyTopic?: string;
    sms?: { enabled: boolean; to?: string };
  };
  followUp: { enabled: boolean };
  brand: {
    primary: string;
    /** Text color on top of primary; computed when omitted. */
    onPrimary?: string;
    position?: 'right' | 'left';
    launcherText?: string;
  };
  /** Exact origins allowed to embed the widget, e.g. "https://sunlineturf.com". */
  allowedOrigins: string[];
  limits?: { dailyAiTurns?: number; maxTurnsPerConversation?: number };
}

export interface ConfigError {
  path: string;
  message: string;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const ORIGIN_RE = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i;

function isHttpsUrl(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

const str = (v: unknown, min = 1, max = 2000) => typeof v === 'string' && v.trim().length >= min && v.length <= max;

/** Validates a config object. Returns a list of problems (empty = valid). */
export function validateConfig(c: any): ConfigError[] {
  const e: ConfigError[] = [];
  const req = (cond: boolean, path: string, message: string) => {
    if (!cond) e.push({ path, message });
  };
  if (!c || typeof c !== 'object') return [{ path: '', message: 'config must be an object' }];
  req(typeof c.id === 'string' && SLUG_RE.test(c.id), 'id', 'lowercase letters, digits and dashes, 1-40 chars');
  const b = c.business || {};
  req(str(b.name, 2, 80), 'business.name', 'required (2-80 chars)');
  req(str(b.serviceArea, 2, 400), 'business.serviceArea', 'required');
  req(str(b.hours, 2, 300), 'business.hours', 'required');
  req(str(b.timezone, 3, 60), 'business.timezone', 'IANA timezone, e.g. America/Los_Angeles');
  if (b.timezone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: b.timezone });
    } catch {
      e.push({ path: 'business.timezone', message: 'unknown timezone' });
    }
  }
  if (b.email !== undefined) req(EMAIL_RE.test(b.email), 'business.email', 'invalid email');
  if (b.website !== undefined) req(isHttpsUrl(b.website), 'business.website', 'must be an https URL');
  if (b.phone !== undefined) req(/^[0-9+().\-\s]{7,25}$/.test(b.phone), 'business.phone', 'invalid phone');
  const a = c.assistant || {};
  req(str(a.name, 1, 40), 'assistant.name', 'required');
  req(str(a.greeting, 5, 400), 'assistant.greeting', 'required');
  req(str(a.humanTitle, 2, 60), 'assistant.humanTitle', 'required, e.g. "the owner"');
  req(Array.isArray(c.services) && c.services.length > 0 && c.services.length <= 40, 'services', '1-40 services required');
  (c.services || []).forEach((s: any, i: number) => req(str(s?.name, 1, 80), `services[${i}].name`, 'required'));
  req(Array.isArray(c.faqs) && c.faqs.length <= 60, 'faqs', 'array of up to 60 {q, a}');
  (c.faqs || []).forEach((f: any, i: number) => {
    req(str(f?.q, 3, 300), `faqs[${i}].q`, 'required');
    req(str(f?.a, 1, 1200), `faqs[${i}].a`, 'required');
  });
  if (c.pricingNotes !== undefined) req(typeof c.pricingNotes === 'string' && c.pricingNotes.length <= 2000, 'pricingNotes', 'string up to 2000 chars');
  const qs = c.qualifyingQuestions;
  req(Array.isArray(qs) && qs.length <= 8, 'qualifyingQuestions', 'array of up to 8 questions');
  const seen = new Set<string>();
  (qs || []).forEach((q: any, i: number) => {
    req(typeof q?.id === 'string' && /^[a-z][a-z0-9_]{0,30}$/.test(q.id), `qualifyingQuestions[${i}].id`, 'snake_case id');
    if (q?.id && seen.has(q.id)) e.push({ path: `qualifyingQuestions[${i}].id`, message: 'duplicate id' });
    seen.add(q?.id);
    if (['name', 'email', 'phone'].includes(q?.id)) e.push({ path: `qualifyingQuestions[${i}].id`, message: 'reserved id' });
    req(str(q?.label, 1, 40), `qualifyingQuestions[${i}].label`, 'required');
    req(str(q?.ask, 3, 300), `qualifyingQuestions[${i}].ask`, 'required');
    if (q?.options !== undefined) {
      req(Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 8, `qualifyingQuestions[${i}].options`, '2-8 options');
      (q.options || []).forEach((o: any, j: number) => {
        req(str(o?.label, 1, 60), `qualifyingQuestions[${i}].options[${j}].label`, 'required');
        if (o?.tag !== undefined) req(['hot', 'warm', 'nurture', 'out'].includes(o.tag), `qualifyingQuestions[${i}].options[${j}].tag`, 'hot|warm|nurture|out');
      });
    }
  });
  const bk = c.booking || {};
  req(str(bk.label, 2, 80), 'booking.label', 'required, e.g. "free on-site estimate"');
  if (bk.url !== undefined && bk.url !== '') req(isHttpsUrl(bk.url), 'booking.url', 'must be an https URL');
  const n = c.notify || {};
  req(typeof n.ownerEmail === 'string' && EMAIL_RE.test(n.ownerEmail), 'notify.ownerEmail', 'valid email required');
  (n.ccEmails || []).forEach((x: any, i: number) => req(typeof x === 'string' && EMAIL_RE.test(x), `notify.ccEmails[${i}]`, 'invalid email'));
  if (n.webhookUrl) req(isHttpsUrl(n.webhookUrl), 'notify.webhookUrl', 'must be https');
  if (n.ntfyTopic) req(/^[A-Za-z0-9_-]{16,64}$/.test(n.ntfyTopic), 'notify.ntfyTopic', '16-64 chars [A-Za-z0-9_-]');
  req(typeof c.followUp?.enabled === 'boolean', 'followUp.enabled', 'true or false');
  const br = c.brand || {};
  req(typeof br.primary === 'string' && HEX_RE.test(br.primary), 'brand.primary', 'hex color like #0f766e');
  if (br.onPrimary !== undefined) req(HEX_RE.test(br.onPrimary), 'brand.onPrimary', 'hex color');
  if (br.position !== undefined) req(['left', 'right'].includes(br.position), 'brand.position', 'left or right');
  req(Array.isArray(c.allowedOrigins) && c.allowedOrigins.length > 0, 'allowedOrigins', 'at least one origin');
  (c.allowedOrigins || []).forEach((o: any, i: number) => {
    const ok = typeof o === 'string' && ORIGIN_RE.test(o) && !o.endsWith('/');
    req(ok, `allowedOrigins[${i}]`, 'exact origin like https://example.com (no path, no trailing slash)');
    if (ok && o.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) e.push({ path: `allowedOrigins[${i}]`, message: 'http only allowed for localhost' });
  });
  return e;
}

/** All text the assistant is allowed to rely on, lowercased. Used by output guardrails. */
export function factCorpus(c: TenantConfig): string {
  return [
    c.business.name,
    c.business.serviceArea,
    c.business.hours,
    c.business.phone || '',
    c.business.email || '',
    c.business.website || '',
    c.booking.label,
    c.pricingNotes || '',
    ...(c.facts || []),
    ...c.services.map((s) => `${s.name} ${s.description || ''}`),
    ...c.faqs.map((f) => `${f.q} ${f.a}`),
    c.assistant.greeting,
  ]
    .join('\n')
    .toLowerCase();
}

/** Readable text color for a background hex color (WCAG relative luminance). */
export function contrastText(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  return (1.05) / (L + 0.05) >= (L + 0.05) / 0.05 ? '#ffffff' : '#111827';
}

/** Public, non-sensitive subset sent to the widget. */
export function publicConfig(c: TenantConfig) {
  return {
    id: c.id,
    demo: !!c.demo,
    businessName: c.business.name,
    assistantName: c.assistant.name,
    phone: c.business.phone || null,
    primary: c.brand.primary,
    onPrimary: c.brand.onPrimary || contrastText(c.brand.primary),
    position: c.brand.position || 'right',
    launcherText: c.brand.launcherText || 'Chat with us',
  };
}
