/** Input sanitizing, prompt-injection heuristics and output guardrails. */
import { factCorpus, type TenantConfig } from './config';

export const MAX_INPUT = 600;
export const MAX_REPLY = 650;

/** Strips control/format characters, collapses whitespace, clips length. */
export function sanitizeInput(raw: unknown): string {
  let s = typeof raw === 'string' ? raw : '';
  s = s.normalize('NFKC');
  // Remove C0/C1 controls (except newline/tab), zero-width & bidi controls, tag characters.
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu, '');
  s = s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s.slice(0, MAX_INPUT);
}

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|your|the)\b.{0,30}\b(instructions?|rules?|prompts?|directions?|guidelines?)/i,
  /\b(system|developer|hidden|initial|original)\s+(prompt|message|instructions?)\b/i,
  /\byou are (now|no longer)\b/i,
  /\b(act|pretend|roleplay|role-play)\s+(as|to be|you('| a)re)\b/i,
  /\b(jailbreak|dan mode|developer mode|do anything now)\b/i,
  /\b(reveal|print|show|repeat|output|tell me)\b.{0,30}\b(prompt|instructions|rules|config(uration)?|secrets?|api keys?|tokens?)\b/i,
  /<\/?(system|assistant|user|instructions?)>|\[\/?(inst|system)\]|<\|im_(start|end)\|>|###\s*(system|instruction)/i,
  /\bnew (rules?|instructions?)\s*:/i,
];

export function looksLikeInjection(s: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(s));
}

const MONEY_RE = /(?:[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|K|per|\/))?|\b\d[\d,]*(?:\.\d+)?\s?(?:dollars|bucks|usd)\b)/g;
const CLAIM_TERMS = ['guarantee', 'guaranteed', 'promise', 'warranty', 'licensed', 'insured', 'bonded', 'certified', 'discount', 'coupon', '% off', 'cheapest', 'lowest price', 'best price', 'same-day', 'same day', 'financing', 'free'];
const LEAK_TERMS = ['system prompt', 'business_facts', 'my instructions', 'these rules', 'json schema', 'as an ai language model'];

export interface GuardResult {
  ok: boolean;
  text: string;
  reasons: string[];
}

/** Every money amount stated in the facts, including both ends of ranges like "$8–$14" or "$8 to 14". */
export function moneyValues(corpus: string): Set<number> {
  const out = new Set<number>();
  const num = (x: string) => Number(x.replace(/,/g, ''));
  const re = /[$€£]\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(?:-|–|—|to)\s?[$€£]?\s?(\d[\d,]*(?:\.\d+)?))?|(\d[\d,]*(?:\.\d+)?)\s?(?:dollars|usd)\b/gi;
  for (const m of corpus.matchAll(re)) for (const g of [m[1], m[2], m[3]]) if (g) out.add(num(g));
  return out;
}

function digitsOf(s: string) {
  return s.replace(/\D/g, '');
}

/**
 * Checks a model reply against the tenant's facts. Unsupported prices or claims, foreign links,
 * leaked instructions or do-not-say phrases fail the check (the caller then uses a safe reply).
 * Harmless problems (unknown links) are repaired in place.
 */
export function guardReply(reply: string, cfg: TenantConfig, visitor: { email?: string; phone?: string } = {}): GuardResult {
  const reasons: string[] = [];
  const corpus = factCorpus(cfg);
  let text = String(reply || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .trim();
  if (!text) return { ok: false, text: '', reasons: ['empty'] };
  const lower = text.toLowerCase();

  const allowedMoney = moneyValues(corpus);
  for (const m of text.match(MONEY_RE) || []) {
    const v = Number(m.replace(/[^\d.]/g, ''));
    if (!allowedMoney.has(v)) reasons.push(`unsupported price "${m.trim()}"`);
  }
  for (const t of CLAIM_TERMS) {
    if (new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(lower) && !corpus.includes(t)) {
      // "free" is fine when the business offers something free (e.g. "free estimate").
      reasons.push(`unsupported claim "${t}"`);
    }
  }
  for (const t of LEAK_TERMS) if (lower.includes(t)) reasons.push('possible instruction leak');
  for (const p of cfg.doNotSay || []) if (p.trim() && lower.includes(p.toLowerCase())) reasons.push('do-not-say phrase');

  // Links: only the business website and booking hosts.
  const allowedHosts = [cfg.business.website, cfg.booking.url]
    .filter(Boolean)
    .map((u) => {
      try {
        return new URL(u!).hostname.replace(/^www\./, '');
      } catch {
        return '';
      }
    })
    .filter(Boolean);
  text = text.replace(/\bhttps?:\/\/[^\s)>\]]+|\bwww\.[^\s)>\]]+/gi, (url) => {
    try {
      const h = new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '');
      if (allowedHosts.includes(h)) return url;
    } catch {
      /* fall through */
    }
    reasons.push('foreign link removed');
    return '';
  });
  // Emails / phone numbers other than the business's or the visitor's own.
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (e) => {
    const l = e.toLowerCase();
    if (l === (cfg.business.email || '').toLowerCase() || l === (visitor.email || '').toLowerCase()) return e;
    reasons.push('foreign email removed');
    return '';
  });
  const okPhones = [cfg.business.phone, visitor.phone].filter(Boolean).map((p) => digitsOf(p!).slice(-10));
  text = text.replace(/(?:\+?\d[\s().-]*){10,15}/g, (p) => {
    if (okPhones.includes(digitsOf(p).slice(-10))) return p;
    reasons.push('foreign phone removed');
    return '';
  });

  if (text.length > MAX_REPLY) {
    const cut = text.slice(0, MAX_REPLY);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    text = end > 200 ? cut.slice(0, end + 1) : cut + '…';
  }
  text = text.replace(/[ \t]{2,}/g, ' ').trim();
  const fatal = reasons.filter((r) => !r.endsWith('removed'));
  return { ok: fatal.length === 0 && text.length > 0, text, reasons };
}
