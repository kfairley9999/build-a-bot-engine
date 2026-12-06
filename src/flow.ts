/**
 * Deterministic conversation state machine. The language model phrases replies and answers
 * questions from the business facts; this module alone decides what to ask next, what counts as
 * an answer, when a lead is qualified and how hot it is.
 */
import type { TenantConfig, Temperature } from './config';
import { cleanName, findEmail, findPhone, looksLikeQuestion, matchOption, validPhone, EMAIL_RE } from './extract';

export type Pending = { kind: 'question'; id: string } | { kind: 'name' } | { kind: 'contact' } | { kind: 'done' };

export interface ConvState {
  v: 1;
  name?: string;
  email?: string;
  phone?: string;
  answers: Record<string, string>;
  /** Questions the visitor declined or could not answer; not asked again. */
  skipped: string[];
  pending: Pending;
  qualified: boolean;
  handoff: boolean;
  turns: number;
  /** How many times the current pending item has been asked without an answer. */
  asks: number;
}

export function initialState(cfg: TenantConfig): ConvState {
  const s: ConvState = { v: 1, answers: {}, skipped: [], pending: { kind: 'done' }, qualified: false, handoff: false, turns: 0, asks: 0 };
  s.pending = nextPending(s, cfg);
  return s;
}

/** What the assistant should collect next, in order: questions -> name -> contact -> done. */
export function nextPending(s: ConvState, cfg: TenantConfig): Pending {
  for (const q of cfg.qualifyingQuestions) {
    if (s.answers[q.id] === undefined && !s.skipped.includes(q.id)) return { kind: 'question', id: q.id };
  }
  if (!s.name) return { kind: 'name' };
  if (!s.email && !s.phone) return { kind: 'contact' };
  return { kind: 'done' };
}

export function pendingPrompt(s: ConvState, cfg: TenantConfig): { text: string; options?: string[] } | null {
  const p = s.pending;
  if (p.kind === 'question') {
    const q = cfg.qualifyingQuestions.find((x) => x.id === p.id)!;
    return { text: q.ask, options: q.options?.map((o) => o.label) };
  }
  if (p.kind === 'name') return { text: "What's your first name?" };
  if (p.kind === 'contact') return { text: `What's the best phone number or email for ${cfg.assistant.humanTitle} to reach you?` };
  return null;
}

export interface Suggested {
  name?: string;
  email?: string;
  phone?: string;
  answers?: Record<string, string>;
}

export interface ApplyResult {
  state: ConvState;
  /** Fields newly accepted this turn. */
  accepted: string[];
  /** True if the visitor answered the pending item. */
  answeredPending: boolean;
}

/** Free-text answers: ZIP/postal questions need a real code; anything else is taken as typed (clipped). */
export function freeTextAnswer(q: { id: string; label?: string }, text: string): string | null {
  if (/zip|postal/i.test(`${q.id} ${q.label || ''}`)) {
    const m = text.match(/(?<!\d)\d{5}(?:-\d{4})?(?!\d)/) || text.match(/\b[A-Z]\d[A-Z][ -]?\d[A-Z]\d\b/i);
    return m ? m[0].toUpperCase() : null;
  }
  return text.slice(0, 200);
}

const SKIP_RE = /^(skip|pass|not sure|no idea|idk|i don'?t know|rather not( say)?|prefer not( to say)?|n\/?a)\.?$/i;

/**
 * Applies a visitor message (and optional model suggestions, which are re-validated) to the state.
 * Pure function: returns a new state.
 */
export function applyMessage(prev: ConvState, cfg: TenantConfig, message: string, suggested: Suggested = {}): ApplyResult {
  const s: ConvState = structuredClone(prev);
  const accepted: string[] = [];
  let answeredPending = false;
  s.turns += 1;

  const email = findEmail(message) || (suggested.email && EMAIL_RE.test(suggested.email) && message.toLowerCase().includes(suggested.email.toLowerCase()) ? suggested.email.toLowerCase() : null);
  if (email && email !== s.email) {
    s.email = email;
    accepted.push('email');
  }
  const phone = findPhone(message);
  if (phone && validPhone(phone) && phone !== s.phone) {
    s.phone = phone;
    accepted.push('phone');
  }

  const p = s.pending;
  const isQ = looksLikeQuestion(message);
  if (p.kind === 'question') {
    const q = cfg.qualifyingQuestions.find((x) => x.id === p.id)!;
    let ans: string | null = null;
    if (q.options?.length) {
      // Strict match first (label, number, containment), then a validated model suggestion, then keywords.
      // A visitor's question is never read as a keyword answer ("how much is turf?" is not "Repair existing turf").
      ans = matchOption(q, message, false);
      const sug = suggested.answers?.[q.id];
      if (!ans && sug) ans = q.options.some((o) => o.label === sug) ? sug : matchOption(q, sug, false);
      if (!ans && !isQ) ans = matchOption(q, message);
    } else if (!isQ && message.trim().length >= 1 && !(email || phone)) {
      ans = freeTextAnswer(q, message.trim());
    }
    if (ans) {
      s.answers[q.id] = ans;
      accepted.push(q.id);
      answeredPending = true;
    } else if (SKIP_RE.test(message.trim()) || (s.asks >= 2 && !isQ)) {
      s.skipped.push(q.id);
      answeredPending = true;
    }
  } else if (p.kind === 'name') {
    let name = isQ ? null : cleanName(message.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '').replace(/(?:\+?\d[\s().-]*){7,}/g, '').replace(/[,;]+/g, ' ').trim());
    if (!name && suggested.name) {
      const c = cleanName(suggested.name);
      if (c && message.toLowerCase().includes(c.split(' ')[0].toLowerCase())) name = c;
    }
    if (name) {
      s.name = name;
      accepted.push('name');
      answeredPending = true;
    }
  } else if (p.kind === 'contact') {
    if (s.email || s.phone) answeredPending = true;
  }

  // Opportunistically accept answers to other (not-yet-pending) choice questions from the model.
  for (const q of cfg.qualifyingQuestions) {
    if (s.answers[q.id] !== undefined || !q.options?.length) continue;
    const sug = suggested.answers?.[q.id];
    if (sug && q.options.some((o) => o.label === sug)) {
      s.answers[q.id] = sug;
      accepted.push(q.id);
    }
  }

  const before = JSON.stringify(s.pending);
  s.pending = nextPending(s, cfg);
  s.asks = JSON.stringify(s.pending) === before ? s.asks + 1 : 0;
  s.qualified = isQualified(s, cfg);
  return { state: s, accepted, answeredPending };
}

export function hasContact(s: ConvState): boolean {
  return !!(s.name && (s.email || s.phone));
}

export function isQualified(s: ConvState, cfg: TenantConfig): boolean {
  if (!hasContact(s)) return false;
  return cfg.qualifyingQuestions.every((q) => q.required === false || s.answers[q.id] !== undefined || s.skipped.includes(q.id));
}

/** Lead temperature from option tags: any "out" wins, then nurture, then hot, else warm. */
export function temperature(s: ConvState, cfg: TenantConfig): Temperature {
  const tags: Temperature[] = [];
  for (const q of cfg.qualifyingQuestions) {
    const a = s.answers[q.id];
    const t = q.options?.find((o) => o.label === a)?.tag;
    if (t) tags.push(t);
  }
  if (tags.includes('out')) return 'out';
  if (tags.includes('nurture')) return 'nurture';
  if (tags.includes('hot')) return 'hot';
  return 'warm';
}

/** Booking link with the visitor's details prefilled (works with Calendly and Cal.com; ignored elsewhere). */
export function bookingUrl(cfg: TenantConfig, s: ConvState): string | null {
  if (!cfg.booking.url) return null;
  const u = new URL(cfg.booking.url);
  const host = u.hostname;
  if (/(^|\.)calendly\.com$|(^|\.)cal\.com$/.test(host)) {
    if (s.name && !u.searchParams.has('name')) u.searchParams.set('name', s.name);
    if (s.email && !u.searchParams.has('email')) u.searchParams.set('email', s.email);
  }
  return u.toString();
}

export function summarize(s: ConvState, cfg: TenantConfig): string {
  const parts = cfg.qualifyingQuestions.filter((q) => s.answers[q.id]).map((q) => `${q.label}: ${s.answers[q.id]}`);
  return parts.join(' · ');
}
