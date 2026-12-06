/**
 * One chat turn: sanitize -> deterministic extraction -> model phrasing (optional) -> guardrails ->
 * deterministic next step. Pure apart from the injected model call, so it is fully unit-tested.
 */
import type { TenantConfig } from './config';
import { applyMessage, bookingUrl, hasContact, pendingPrompt, type ConvState } from './flow';
import { looksLikeQuestion, wantsHuman } from './extract';
import { guardReply, looksLikeInjection, sanitizeInput } from './guard';
import { matchFaq, offTopicAnswer, topicalAnswer, unsureAnswer } from './fallback';
import { systemPrompt, wrapVisitor, type ChatTurn } from './prompt';
import type { LlmOut } from './llm';

export type ModelFn = (system: string, history: { role: string; content: string }[]) => Promise<LlmOut | null>;

export interface TurnInput {
  cfg: TenantConfig;
  state: ConvState;
  history: ChatTurn[];
  message: string;
  model?: ModelFn | null;
}

export interface TurnOutput {
  state: ConvState;
  reply: string;
  options?: string[];
  booking?: { url: string | null; label: string } | null;
  call?: string | null;
  handoff: boolean;
  source: 'model' | 'fallback' | 'guarded';
  modelName?: string;
  guardReasons: string[];
  flagged: boolean;
  /** Became qualified on this turn. */
  justQualified: boolean;
  /** Contact details first captured on this turn. */
  justGotContact: boolean;
  visitorText: string;
}

function closing(cfg: TenantConfig, s: ConvState): string {
  const who = cfg.assistant.humanTitle;
  const first = s.name ? `, ${s.name.split(' ')[0]}` : '';
  return cfg.booking.url
    ? `Thanks${first}! You're all set on my end. Tap "Book your ${cfg.booking.label}" to pick a time that works, and ${who} will follow up either way.`
    : `Thanks${first}! I've passed everything to ${who}, who will follow up with you soon.`;
}

export async function runTurn(input: TurnInput): Promise<TurnOutput> {
  const { cfg, history } = input;
  const text = sanitizeInput(input.message);
  const flagged = looksLikeInjection(text);
  const prev = input.state;
  const hadContact = hasContact(prev);
  const wasQualified = prev.qualified;

  // 1) Deterministic pass first, so model output can never overwrite what code already extracted.
  let applied = applyMessage(prev, cfg, text);
  let modelOut: LlmOut | null = null;
    if (input.model && !flagged) {
    const sys = systemPrompt(cfg, applied.state, { injection: flagged });
    const hist = [...history.slice(-10).map((h) => ({ role: h.role, content: h.role === 'user' ? wrapVisitor(h.content) : h.content })), { role: 'user', content: wrapVisitor(text) }];
    modelOut = await input.model(sys, hist);
    if (modelOut) {
      // Re-apply with model suggestions (validated again inside applyMessage).
      applied = applyMessage(prev, cfg, text, modelOut.extracted);
    }
  }
  const s = applied.state;
  // The model may only trigger a handoff for a question it could not answer; plain answers never do.
  const handoff = wantsHuman(text) || (!!modelOut?.handoff && looksLikeQuestion(text));
  if (handoff) s.handoff = true;
  const next = pendingPrompt(s, cfg);
  const nextText = next?.text ?? closing(cfg, s);

  let reply = '';
  let source: TurnOutput['source'] = 'fallback';
  let guardReasons: string[] = [];
  if (modelOut) {
    const g = guardReply(modelOut.reply, cfg, s);
    guardReasons = g.reasons;
    if (g.ok) {
      reply = g.text;
      source = 'model';
      // The visible next question must always be the real next step. Models sometimes repeat an old
      // question (even when told the next step), or their suggestions advanced the flow, so any
      // trailing question they wrote is dropped and the deterministic one is appended.
      if (next) {
        for (let i = 0; i < 3 && reply.trim().endsWith('?'); i++) reply = dropTrailingQuestion(reply);
        reply = `${reply} ${next.text}`.trim();
      }
      if (!next && s.qualified && !wasQualified) reply = closing(cfg, s);
    } else {
      source = 'guarded';
    }
  }
  if (!reply) {
    let answer = '';
    if (flagged) answer = offTopicAnswer(cfg);
    else if (handoff) answer = `No problem, I'll flag this for ${cfg.assistant.humanTitle} to reach out personally.${cfg.business.phone ? ` You can also call ${cfg.business.phone}.` : ''}`;
    else if (looksLikeQuestion(text) || source === 'guarded') answer = matchFaq(cfg, text) || topicalAnswer(cfg, text) || unsureAnswer(cfg);
    else if (applied.answeredPending || applied.accepted.length) answer = applied.accepted.includes('name') && s.name ? `Nice to meet you, ${s.name.split(' ')[0]}!` : 'Got it, thanks.';
    else if (prev.asks >= 1 && prev.pending.kind !== 'done') answer = 'Sorry, I didn’t quite catch that.';
    reply = [answer, nextText].filter(Boolean).join(' ');
  }

  const showBooking = s.qualified && s.pending.kind === 'done';
  return {
    state: s,
    reply,
    options: next?.options,
    booking: showBooking ? { url: bookingUrl(cfg, s), label: `Book your ${cfg.booking.label}` } : null,
    call: (handoff || showBooking) && cfg.business.phone ? cfg.business.phone : null,
    handoff,
    source,
    modelName: modelOut?.model,
    guardReasons,
    flagged,
    justQualified: s.qualified && !wasQualified,
    justGotContact: hasContact(s) && !hadContact,
    visitorText: text,
  };
}

/**
 * Removes the final question (keeps the rest). Cuts at the last sentence break; if the question is
 * part of one long sentence ("Turf lasts 10 years, what area are you thinking about?") it cuts at the
 * last comma, semicolon or dash instead, so the factual part of the reply is not lost.
 */
export function dropTrailingQuestion(text: string): string {
  const t = text.trim();
  if (!t.endsWith('?')) return t;
  const body = t.slice(0, -1);
  const stop = Math.max(body.lastIndexOf('. '), body.lastIndexOf('! '), body.lastIndexOf('? '), body.lastIndexOf('\n'));
  if (stop !== -1) return t.slice(0, stop + 1).trim();
  const soft = Math.max(body.lastIndexOf(', '), body.lastIndexOf('; '), body.lastIndexOf(' - '), body.lastIndexOf(' — '));
  return soft > 20 ? body.slice(0, soft).trim() + '.' : '';
}
