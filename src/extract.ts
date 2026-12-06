/** Deterministic extractors. The model may suggest values, but code decides what is accepted. */
import type { QualifyingQuestion } from './config';

const EMAIL_FIND = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
export const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

export function findEmail(text: string): string | null {
  const m = text.match(EMAIL_FIND);
  return m ? m[0].toLowerCase().replace(/\.+$/, '') : null;
}

/** Finds a North American or international phone number. Returns digits with optional leading +. */
export function findPhone(text: string): string | null {
  const cleaned = text.replace(EMAIL_FIND, ' ');
  // A digit run must stand alone: "626-555-9999999999" is not a phone number.
  const m = cleaned.match(/(?<!\d)(?:\+?\d[\s().-]*){10,15}(?!\d)/);
  if (!m) return null;
  const raw = m[0].trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  if (!raw.startsWith('+') && digits.length !== 10 && !(digits.length === 11 && digits.startsWith('1'))) return null;
  if (/^(\d)\1+$/.test(digits)) return null; // 0000000000 etc.
  if (digits.length === 10) return formatUS(digits);
  if (digits.length === 11 && digits.startsWith('1')) return formatUS(digits.slice(1));
  return (raw.startsWith('+') ? '+' : '') + digits;
}

function formatUS(d: string): string {
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

export function validPhone(v: string): boolean {
  const d = v.replace(/\D/g, '');
  return d.length >= 10 && d.length <= 15 && !/^(\d)\1+$/.test(d);
}

const NOT_NAMES = new Set(
  'hi hello hey yes no yeah yep nope ok okay sure thanks thank you maybe idk not sure none na n/a help price prices cost quote turf lawn grass backyard front yard estimate asap soon today tomorrow weekend morning afternoon evening good great fine cool'.split(' '),
);

/** Normalizes a candidate person name; returns null if it does not look like one. */
export function cleanName(v: string): string | null {
  let s = v.trim().replace(/\s+/g, ' ');
  s = s.replace(/^(hi|hello|hey)[,!.\s]+/i, '');
  const intro = s.match(/^(?:it'?s|i'?m|i am|my name is|my name's|this is|name'?s|call me)\s+(.+)$/i);
  if (intro) s = intro[1];
  s = s.replace(/[.!,]+$/, '').trim();
  if (s.length < 2 || s.length > 60) return null;
  if (/[?@\d_<>{}[\]\\/|=*#$%^&]/.test(s)) return null;
  const words = s.split(' ');
  if (words.length > 4) return null;
  if (!words.every((w) => /^[\p{L}][\p{L}'’.-]*$/u.test(w))) return null;
  if (words.length === 1 && NOT_NAMES.has(words[0].toLowerCase())) return null;
  if (words.some((w) => NOT_NAMES.has(w.toLowerCase())) && words.length <= 2 && !intro) return null;
  return words.map((w) => (w === w.toLowerCase() || w === w.toUpperCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w)).join(' ');
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/[^a-z0-9+\- ]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\basap\b/g, 'as soon as possible')
    .trim();

/**
 * Matches a free-text answer to one of a question's options.
 * Accepts the exact label, a 1-based number ("2"), or an unambiguous keyword overlap.
 */
export function matchOption(q: QualifyingQuestion, text: string, loose = true): string | null {
  if (!q.options || q.options.length === 0) return null;
  const t = norm(text);
  if (!t) return null;
  const labels = q.options.map((o) => o.label);
  const exact = labels.find((l) => norm(l) === t);
  if (exact) return exact;
  const num = t.match(/^(?:option\s*)?(\d)$/);
  if (num) {
    const i = Number(num[1]) - 1;
    if (i >= 0 && i < labels.length) return labels[i];
  }
  const contained = labels.filter((l) => {
    const nl = norm(l);
    return nl.length >= 3 && (t.includes(nl) || (t.length >= 4 && nl.includes(t)));
  });
  if (contained.length === 1) return contained[0];
  if (!loose) return null;
  const stop = new Set(['the', 'a', 'an', 'in', 'of', 'to', 'and', 'or', 'my', 'is', 'it', 'ft', 'sq', 'just', 'not', 'yard', 'area', 'space', 'existing', 'as', 'on']);
  const tw = new Set(t.split(' ').filter((w) => w.length > 1 && !stop.has(w)));
  let best: string | null = null;
  let bestScore = 0;
  let tie = false;
  for (const l of labels) {
    const lw = norm(l)
      .split(' ')
      .filter((w) => w.length > 2 && !stop.has(w));
    const hits = lw.filter((w) => tw.has(w) || [...tw].some((x) => x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))).length;
    if (hits > bestScore) {
      best = l;
      bestScore = hits;
      tie = false;
    } else if (hits === bestScore && hits > 0) tie = true;
  }
  return bestScore > 0 && !tie ? best : null;
}

/** True when a message reads like a question rather than an answer. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t.endsWith('?') || /^(how|what|when|where|why|who|which|do|does|did|can|could|will|would|is|are|should|may)\b/.test(t);
}

/** True when the visitor is asking for a person. */
export function wantsHuman(text: string): boolean {
  return /\b(real person|human|talk to (someone|somebody|a person|the owner|an agent)|speak (to|with) (someone|somebody|a person|the owner)|call me|representative|manager)\b/i.test(text);
}
