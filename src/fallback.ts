/** Deterministic answers used when the model is unavailable, over budget, or fails guardrails. */
import type { TenantConfig } from './config';

const STOP = new Set('a an the is are do does you your i me my we our to of for in on at it and or can could would will with how what when where why which there this that be have has get any about much many'.split(' '));
const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/(ing|es|s)$/, ''));

/** Best FAQ answer by keyword overlap, or null if nothing is close enough. */
export function matchFaq(cfg: TenantConfig, question: string): string | null {
  const qt = new Set(tokens(question));
  if (qt.size === 0) return null;
  let best: { a: string; score: number } | null = null;
  for (const f of cfg.faqs) {
    const ft = new Set(tokens(f.q));
    let hit = 0;
    for (const w of qt) if (ft.has(w)) hit++;
    const score = hit / Math.max(2, Math.min(qt.size, ft.size));
    if (hit > 0 && (!best || score > best.score)) best = { a: f.a, score };
  }
  return best && best.score >= 0.5 ? best.a : null;
}

export function topicalAnswer(cfg: TenantConfig, q: string): string | null {
  const t = q.toLowerCase();
  if (/\b(hours?|open|close|closing|weekend|saturday|sunday)\b/.test(t)) return `Our hours are ${cfg.business.hours}.`;
  if (/\b(area|serve|service area|cover|travel|zip|city|located|location|near)\b/.test(t)) return `We serve ${cfg.business.serviceArea}.`;
  if (/\b(price|cost|how much|quote|estimate|rate|charge|expensive|cheap|budget)\b/.test(t))
    return cfg.pricingNotes?.trim() ? cfg.pricingNotes.trim() : `Pricing depends on the project, so ${cfg.assistant.humanTitle} gives exact numbers after a quick look.`;
  if (/\b(services?|offer|do you do|install)\b/.test(t)) return `We offer ${cfg.services.map((s) => s.name).join(', ')}.`;
  if (/\b(are you (a )?(bot|ai|robot|human|real))\b/.test(t)) return `I'm ${cfg.business.name}'s AI assistant. ${cap(cfg.assistant.humanTitle)} handles every job personally.`;
  return null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function unsureAnswer(cfg: TenantConfig): string {
  return `Good question. I don't want to guess, so I'll make sure ${cfg.assistant.humanTitle} answers that personally.`;
}

export function offTopicAnswer(cfg: TenantConfig): string {
  return `I can only help with ${cfg.business.name} questions and getting you set up with ${cfg.assistant.humanTitle}.`;
}
